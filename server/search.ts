import type { Express } from 'express'
import { z } from 'zod'
import type { Wish } from '../wishlist.ts'
import type { Database } from './database.ts'
import { limitRequests } from './limits.ts'
import { searchPsn } from './psn.ts'

const query = z.string().trim().min(1).max(100)
const store = z.enum(['Steam', 'PSN']).default('Steam')
const results = z.object({
  items: z.array(z.object({ name: z.string(), logo: z.string() })),
})

const storeItem = z.object({
  id: z.number(),
  assets: z.object({library_capsule: z.string().optional()}).optional(),
  release: z.object({
    is_coming_soon: z.boolean().optional(),
    steam_release_date: z.number().optional(),
    coming_soon_display: z.string().optional(),
  }).optional(),
})

function releaseLabel(release: z.infer<typeof storeItem>['release']) {
  if (!release?.is_coming_soon) return
  if (!release.steam_release_date) return 'Coming soon'
  const date = new Date(release.steam_release_date * 1000)
  switch (release.coming_soon_display) {
    case 'date_full': return date.toISOString().slice(0, 10)
    case 'date_quarter': return 'Q' + (Math.floor(date.getUTCMonth() / 3) + 1) + ' ' + date.getUTCFullYear()
    case 'date_month': return date.toLocaleString('en', {month: 'long', year: 'numeric', timeZone: 'UTC'})
    case 'date_year': return String(date.getUTCFullYear())
    default: return 'Coming soon'
  }
}

async function loadStoreDetails(games: Wish[]) {
  const url = new URL('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/')
  url.searchParams.set('input_json', JSON.stringify({
    ids: games.map(game => ({appid: game.appId})),
    context: {country_code: 'US', language: 'english'},
    data_request: {include_assets: true, include_release: true},
  }))
  const response = await fetch(url, {signal: AbortSignal.timeout(2500), redirect: 'error'})
  if (!response.ok) return
  const data = z.object({response: z.object({store_items: z.array(storeItem)})}).parse(await response.json())
  for (const item of data.response.store_items) {
    const game = games.find(game => game.appId === item.id)
    if (!game) continue
    const path = item.assets?.library_capsule
    if (path && /^[a-z0-9_/-]+\.(jpg|png|webp)$/i.test(path)) {
      game.cover = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/' + item.id + '/' + path
    }
    game.release = releaseLabel(item.release)
  }
}

export async function steamProducts(term: string) {
  const url = new URL('https://store.steampowered.com/search/results/')
  // Steam's game-only filter excludes soundtracks, DLC and software.
  url.search = new URLSearchParams({ term, category1: '998', json: '1', l: 'english', cc: 'us' }).toString()
  const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'error' })
  if (!response.ok) throw new Error()
  const { items } = results.parse(await response.json())
  const games: Wish[] = []
  for (const item of items) {
    // The store includes the app ID only in the logo URL.
    const appId = Number(item.logo.match(/\/apps\/(\d{1,10})\//)?.[1])
    const title = item.name.replaceAll('&amp;', '&').trim()
    if (!appId || !title || title.length > 256) continue
    const cover = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`
    games.push({ appId, title, cover })
    if (games.length === 10) break
  }
  return games
}

async function searchSteam(term: string) {
  const games = await steamProducts(term)
  // New releases often use a hashed artwork path that the search endpoint omits.
  if (games.length) await loadStoreDetails(games).catch(() => undefined)
  return games
}

export function registerSearch(app: Express, db: Database) {
  const limit = limitRequests(db, 'search', {
    limit: 30,
    windowMs: 60_000,
    message: 'Too many searches. Try again in a minute.',
  })

  app.get('/api/search', limit, async (req, res) => {
    const { data } = query.safeParse(req.query.q)
    if (!data) {
      res.status(400).json({ error: 'Enter a game title of up to 100 characters.' })
      return
    }
    const { data: platform } = store.safeParse(req.query.platform)
    if (!platform) {
      res.status(400).json({ error: 'Select Steam or PSN.' })
      return
    }
    try {
      const games = platform === 'PSN' ? await searchPsn(data) : await searchSteam(data)
      res.json({ games })
    } catch {
      res.status(502).json({ error: platform + ' search is unavailable. Try again later or add the game manually.' })
    }
  })
}
