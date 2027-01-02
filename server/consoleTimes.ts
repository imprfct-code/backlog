import type { GameTimes } from '../shared.ts'
import type { Database } from './database.ts'
import { normalizeTitle, type TimeIndex, type TimeLoader } from './times.ts'

const day = 86_400_000

function minutes(value?: string) {
  const match = value?.trim().match(/^(\d*)([¼½¾]?)\s*(hours?|minutes?)$/i)
  if (!match) return null
  const fraction = match[2] === '½' ? .5 : match[2] === '¼' ? .25 : match[2] === '¾' ? .75 : 0
  return Math.round((Number(match[1]) + fraction) * (/hour/i.test(match[3]) ? 60 : 1)) || null
}

async function fetchTimes(slug: string, id: number): Promise<GameTimes | undefined> {
  const response = await fetch('https://www.dekudeals.com/items/' + slug, {
    signal: AbortSignal.timeout(5000), redirect: 'error',
  })
  if (response.status === 404) return
  if (!response.ok) throw new Error('Console times unavailable')
  const html = await response.text()
  const block = html.match(/howlongtobeat\.com\/game(?:\.php\?id=|\/)(\d+)['"][\s\S]{0,700}?<\/ul>/i)
  if (!block || Number(block[1]) !== id) return
  const main = minutes(block[0].match(/Main Story:<\/strong>\s*([^<]+)/i)?.[1])
  const extra = minutes(block[0].match(/Main \+ Extras?:<\/strong>\s*([^<]+)/i)?.[1])
  const complete = minutes(block[0].match(/Completionist:<\/strong>\s*([^<]+)/i)?.[1])
  if (main || extra || complete) return {id, main, extra, complete}
}

// Console releases may already have an HLTB ID but no estimates in the historical catalog.
export function consoleTimes(db: Database, catalog: TimeLoader) {
  db.exec('CREATE TABLE IF NOT EXISTS console_times (title TEXT PRIMARY KEY, id INTEGER, data TEXT, next_check INTEGER NOT NULL)')
  const cached = db.prepare('SELECT title, id, data FROM console_times WHERE data IS NOT NULL')
  const saved = db.prepare('SELECT next_check FROM console_times WHERE title = ? AND id = ?')
  const save = db.prepare(`
    INSERT INTO console_times VALUES (?, ?, ?, ?)
    ON CONFLICT(title) DO UPDATE SET id = excluded.id, next_check = excluded.next_check,
      data = CASE WHEN excluded.id = id THEN COALESCE(excluded.data, data) ELSE excluded.data END
  `)
  let current: TimeIndex | undefined
  let nextCheck = 0

  async function times() {
    const index = await catalog.times()
    if (index && current !== index) {
      const rows = cached.all()
      const pending = rows.length ? await catalog.pending() : undefined
      for (const row of rows) {
        const key = String(row.title)
        if (!(key in index) && pending?.[key]?.id === row.id) index[key] = JSON.parse(String(row.data))
      }
      if (!rows.length || pending) current = index
    }
    return index
  }

  async function refresh() {
    const now = Date.now()
    if (now < nextCheck) return
    nextCheck = now + 6 * 60 * 60_000
    const games = db.prepare(`
      SELECT DISTINCT json_extract(game, '$.title') AS title FROM visible_games
      WHERE json_extract(game, '$.status') = 'Playing'
        AND json_extract(game, '$.platform') IN ('PSN', 'Xbox', 'Nintendo')
        AND (json_extract(game, '$.statusMode') = 'manual' OR json_extract(game, '$.lastPlayed') >= ?)
    `).all(now - 30 * day)
    if (!games.length) return
    const pending = await catalog.pending()
    if (!pending) return
    for (const {title} of games) {
      const key = normalizeTitle(String(title))
      const candidate = pending[key]
      if (!candidate || Number(saved.get(key, candidate.id)?.next_check ?? 0) > now) continue
      const {slug, id} = candidate
      const result = await fetchTimes(slug, id).catch(() => null)
      const delay = result === null ? 6 * 60 * 60_000 : result ? 7 * day : day
      save.run(key, id, result ? JSON.stringify(result) : null, now + delay)
      if (result && current && (!(key in current) || current[key]?.id === id)) current[key] = result
      nextCheck = now + 30 * 60_000
      break
    }
  }

  return {times, refresh}
}
