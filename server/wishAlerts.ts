import { sources, type Source } from '../shared.ts'
import { priceBatchSize, type GamePrices, type LoadPrices, type Regions } from '../stores.ts'
import { wishKeys, type Wish } from '../wishlist.ts'
import type { Database } from './database.ts'

type Product = Pick<Wish, 'title' | 'appId' | 'psnId'>
type Snapshot = Partial<Record<Source, {region: string, percent: number}>> & {upcoming?: boolean}

export function watchWishlist(db: Database, getRegions: (user: string) => Regions, load: LoadPrices) {
  db.transaction(() => {
    if (!db.prepare('PRAGMA table_info(wishlist)').all().some(column => column.name === 'next_check')) {
      db.exec('ALTER TABLE wishlist ADD COLUMN next_check INTEGER NOT NULL DEFAULT 0')
      db.exec('ALTER TABLE wishlist ADD COLUMN price_state TEXT')
    }
    db.exec('CREATE INDEX IF NOT EXISTS wish_checks ON wishlist(next_check)')
  })
  const next = db.prepare('SELECT user_id, next_check FROM wishlist ORDER BY next_check LIMIT 1')
  const due = db.prepare('SELECT wish FROM wishlist WHERE user_id = ? AND next_check <= ? ORDER BY next_check LIMIT ?')
  const find = db.prepare('SELECT rowid, wish, price_state, next_check FROM wishlist WHERE user_id = ? AND title_key = ? AND app_id IS ?')
  const save = db.prepare('UPDATE wishlist SET price_state = ?, next_check = ?, wish = ? WHERE rowid = ?')
  const notify = db.prepare('INSERT INTO events (user_id, kind, wish_title, body, created_at) VALUES (?, ?, ?, ?, ?)')

  function record(user: string, games: Product[], regions: Regions, prices: GamePrices[]) {
    // A wish or the user's regions may have changed while the stores were responding.
    const current = getRegions(user)
    if (sources.some(store => current[store] !== regions[store])) return
    db.transaction(() => {
      const now = Date.now()
      games.forEach((game, i) => {
        const row = find.get(user, wishKeys({...game, cover: ''}).titleKey, game.appId ?? null)
        if (!row) return
        const wish: Wish = JSON.parse(String(row.wish))
        if (wish.title !== game.title || wish.psnId !== game.psnId) return
        const previous: Snapshot = row.price_state ? JSON.parse(String(row.price_state)) : {}
        const state = {...previous}
        const price = prices[i]
        const release = wish.release && /^\d{4}-\d\d-\d\d$/.test(wish.release) ? Date.parse(wish.release) : NaN
        const upcoming = price.upcoming ?? (!price.failed && Number.isFinite(release) ? release > now : undefined)
        if (upcoming !== undefined) {
          if (previous.upcoming && !upcoming) notify.run(user, 'release', wish.title, null, now)
          state.upcoming = upcoming
        }
        const deals: string[] = []
        for (const store of sources) {
          const offer = price[store]
          if (!offer) continue
          const percent = offer.sale?.percent ?? 0
          const last = previous[store]
          if (last?.region === regions[store] && percent > last.percent) {
            deals.push(store + ' ' + offer.current + ' (' + percent + '% off)')
          }
          state[store] = {region: regions[store], percent}
        }
        if (deals.length) notify.run(user, 'sale', wish.title, deals.join('  /  '), now)
        const snapshot = JSON.stringify(state)
        if (price.upcoming === false) delete wish.release
        else if (wish.appId && price.releaseLabel) wish.release = price.releaseLabel
        const updated = JSON.stringify(wish)
        const nextCheck = now + (price.failed ? 1 : 3) * 60 * 60_000
        if (updated === row.wish && snapshot === row.price_state && Number(row.next_check) > now &&
            (!price.failed || Number(row.next_check) <= nextCheck)) return
        save.run(snapshot, nextCheck, updated, Number(row.rowid))
      })
    })
  }

  async function checkNext() {
    const now = Date.now()
    const row = next.get()
    if (row && Number(row.next_check) <= now) {
      const user = String(row.user_id)
      const games: Wish[] = due.all(user, now, priceBatchSize).map(row => JSON.parse(String(row.wish)))
      const regions = getRegions(user)
      record(user, games, regions, await load(games, regions))
    }
    const idle = Date.now() + 60 * 60_000
    return Math.min(idle, Math.max(Number(next.get()?.next_check ?? idle), Date.now() + 30_000))
  }

  return {record, checkNext}
}
