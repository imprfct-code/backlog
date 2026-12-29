import type { Express } from 'express'
import { z } from 'zod'
import { priceBatchSize, psnLanguages, steamCountries, storeRegions, type GamePrices, type Regions, type StorePrice } from '../stores.ts'
import { requireUser } from './auth.ts'
import type { Database } from './database.ts'
import { limitRequests } from './limits.ts'
import { psnProducts } from './psn.ts'
import { steamItems, steamProducts } from './search.ts'
import { watchWishlist } from './wishAlerts.ts'
import { wishInput } from './wishlist.ts'

const steamCountry = z.enum(steamCountries)
const psnCountry = z.enum(Object.keys(psnLanguages))
const preferences = z.object({ Steam: steamCountry.or(z.literal('')), PSN: psnCountry.or(z.literal('')) })
const identity = wishInput.pick({ title: true, appId: true, psnId: true })
type Game = z.infer<typeof identity>
const request = z.object({
  regions: z.object({ Steam: steamCountry, PSN: psnCountry }),
  games: z.array(identity).min(1).max(priceBatchSize),
})

function productTitle(title: string) {
  return title.replace(/[®™]/g, '')
    .replace(/\s*(?:for )?\(?ps[45](?:\s*(?:&|and|\/)\s*ps[45])?\)?$/i, '')
    .replace(/\s*[-–:]?\s*standard edition$/i, '').trim() || title
}

function productKey(title: string) {
  const name = productTitle(title).toLowerCase()
  return name.normalize('NFD').replace(/[^\p{L}\p{N}+#]/gu, '') || name
}

// PSN sends localized text, including both "1.299,00 TL" and "¥1,299".
function priceAmount(current: string) {
  const digits = current.replace(/[^0-9.,]/g, '')
  const decimals = digits.match(/[.,](\d{1,2})$/)?.[1].length ?? 0
  return Number(digits.replace(/[.,]/g, '')) / 10 ** decimals
}

function offer(url: string, current: string, original?: string, percent?: number, amount = priceAmount(current)): StorePrice {
  const sale = original && original !== current && percent && percent <= 100 ? { original, percent } : undefined
  return { url, current, amount, sale }
}

async function playstation(game: Game, country: string): Promise<GamePrices> {
  const title = productTitle(game.title)
  const products = await psnProducts(title, country)
  const key = productKey(game.title)
  const matches = products.filter(product => product.id === game.psnId || productKey(product.name) === key)
  let item = matches.find(product => product.id === game.psnId && product.price) ??
    matches.find(product => product.price) ?? matches.at(0)
  // Localized editions may have a different name but share the same product ID.
  if (!item && psnLanguages[country] !== 'en' && products.some(product => product.price)) {
    const match = (await psnProducts(title, 'GB')).find(product => productKey(product.name) === key)
    item = products.find(product => product.id === match?.id)
  }
  if (!item) return {}
  const upcoming = item.__typename === 'Concept' || item.skus.some(sku => sku.type === 'PREORDER')
  const price = item.price
  if (!price || price.isTiedToSubscription || price.isExclusive || (!price.isFree && !/\d/.test(price.discountedPrice))) {
    return { upcoming }
  }
  const locale = psnLanguages[country] + '-' + country.toLowerCase()
  const url = 'https://store.playstation.com/' + locale + '/product/' + item.id
  const percent = Number(price.discountText?.match(/\d+/)?.[0])
  return { upcoming, PSN: offer(url, price.isFree ? 'Free' : price.discountedPrice, price.basePrice, percent) }
}

async function steam(games: Game[], country: string): Promise<GamePrices[]> {
  const ids = await Promise.all(games.map(async game => {
    if (game.appId) return game.appId
    const key = productKey(game.title)
    const results = await steamProducts(productTitle(game.title), country).catch(() => null)
    if (!results) return null
    return results.find(item => productKey(item.title) === key)?.appId
  }))
  const appIds = [...new Set(ids.flatMap(id => id ?? []))]
  const items = appIds.length ? await steamItems(appIds, country) : []
  return ids.map(id => {
    if (id === null) return { failed: true }
    const item = items.find(item => item.id === id)
    if (!item || item.success !== 1) return {}
    const option = item.best_purchase_option
    const upcoming = item.release && !!item.release.is_coming_soon
    const release = item.release?.steam_release_date
    const current = item.is_free ? 'Free' : option?.formatted_final_price
    if (!current) return { upcoming, release }
    const url = 'https://store.steampowered.com/app/' + id + '/?cc=' + country.toLowerCase()
    const discount = option?.hide_discount_pct_for_compliance || option?.price_cannot_be_displayed_as_discount
      ? undefined : option?.discount_pct
    const cents = option?.final_price_in_cents
    const amount = item.is_free ? 0 : cents === undefined ? undefined : cents / 100
    return { upcoming, release, Steam: offer(url, current, option?.formatted_original_price, discount, amount) }
  })
}

async function loadPrices(games: Game[], regions: Regions) {
  const failed: GamePrices = { failed: true }
  const [steamPrices, psnPrices] = await Promise.all([
    steam(games, regions.Steam).catch(() => games.map(() => failed)),
    Promise.all(games.map(game => playstation(game, regions.PSN).catch(() => failed))),
  ])
  return steamPrices.map((item, i) => {
    const psn = psnPrices[i]
    const [primary, secondary] = games[i].appId ? [item, psn] : [psn, item]
    const upcoming = primary.upcoming ?? (primary.failed ? undefined : secondary.upcoming)
    return { ...item, ...psn, upcoming }
  })
}

export function registerRegions(app: Express, db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS store_regions (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      steam TEXT NOT NULL,
      psn TEXT NOT NULL
    )
  `)
  if (!db.prepare('PRAGMA table_info(store_regions)').all().some(column => column.name === 'country')) {
    db.exec('ALTER TABLE store_regions ADD COLUMN country TEXT')
  }
  const read = db.prepare('SELECT steam AS Steam, psn AS PSN, country FROM store_regions WHERE user_id = ?')
  const save = db.prepare(`
    INSERT INTO store_regions (user_id, steam, psn) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET steam = excluded.steam, psn = excluded.psn
  `)
  const remember = db.prepare(`
    INSERT INTO store_regions (user_id, steam, psn, country) VALUES (?, '', '', ?)
    ON CONFLICT(user_id) DO UPDATE SET country = excluded.country WHERE country IS NOT excluded.country
  `)

  function settings(user?: string) {
    const row = user && read.get(user)
    const {Steam, PSN, country} = row || {}
    return {country: steamCountry.safeParse(country).data ?? null, regions: preferences.parse({Steam: Steam ?? '', PSN: PSN ?? ''})}
  }

  app.get(['/api/bootstrap', '/api/store-regions'], (req, res, next) => {
    const country = steamCountry.safeParse(req.app.enabled('trust proxy') && req.get('cf-ipcountry')).data ?? null
    const user = res.locals.user?.id
    if (user && country) remember.run(user, country)
    if (req.path === '/api/bootstrap') return next()
    const saved = settings(user)
    res.json({...saved, country: country ?? saved.country})
  })
  app.put('/api/store-regions', requireUser, (req, res) => {
    const { data } = preferences.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Choose a valid region for each store.' })
      return
    }
    save.run(res.locals.user.id, data.Steam, data.PSN)
    res.sendStatus(204)
  })

  return (user: string) => storeRegions(settings(user))
}

export function registerPrices(app: Express, db: Database, getRegions: (user: string) => Regions) {
  const cache = new Map<string, { prices: GamePrices, expires: number }>()
  async function pricesFor(games: Game[], regions: Regions) {
    const keys = games.map(game => JSON.stringify([regions, game.title, game.appId, game.psnId]))
    const prices = keys.map(key => {
      const cached = cache.get(key)
      return cached && cached.expires > Date.now() ? cached.prices : undefined
    })
    const missing = games.flatMap((_, i) => prices[i] ? [] : [i])
    if (missing.length) {
      const fresh = await loadPrices(missing.map(i => games[i]), regions)
      missing.forEach((index, i) => {
        const item = fresh[i]
        prices[index] = item
        if (item.failed) return
        if (cache.size >= 2048) cache.delete(cache.keys().next().value!)
        cache.set(keys[index], { prices: item, expires: Date.now() + 900_000 })
      })
    }
    return prices.map(item => item ?? {failed: true})
  }

  const alerts = watchWishlist(db, getRegions, pricesFor)
  const limit = limitRequests(db, 'prices', {
    limit: 40, windowMs: 60_000, message: 'Too many price requests. Try again in a minute.',
  })
  app.post('/api/wishlist/prices', limit, async (req, res) => {
    const { data } = request.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Check the games and store regions.' })
      return
    }
    const { games, regions } = data
    const prices = await pricesFor(games, regions)
    if (res.locals.user) alerts.record(res.locals.user.id, games, regions, prices)
    res.json({ prices })
  })
  return alerts.checkNext
}
