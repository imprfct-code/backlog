import type { Express } from 'express'
import { z } from 'zod'
import { steamCover } from '../catalog.ts'
import { upcoming } from '../upcoming.ts'
import { requestCache } from '../cache.ts'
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
  name: z.string().optional(),
  visible: z.boolean().optional(),
  tagids: z.array(z.number()).optional(),
  basic_info: z.object({developers: z.array(z.object({name: z.string()})).optional()}).optional(),
  success: z.number().optional(),
  is_free: z.boolean().optional(),
  best_purchase_option: z.object({
    formatted_final_price: z.string(),
    final_price_in_cents: z.coerce.number().nonnegative().optional(),
    formatted_original_price: z.string().optional(),
    discount_pct: z.int().min(0).max(100).optional(),
    hide_discount_pct_for_compliance: z.boolean().optional(),
    price_cannot_be_displayed_as_discount: z.boolean().optional(),
  }).optional().catch(undefined),
  assets: z.object({library_capsule: z.string().optional()}).optional(),
  release: z.object({
    is_coming_soon: z.boolean().optional(),
    steam_release_date: z.number().optional(),
    coming_soon_display: z.string().optional(),
  }).optional(),
})

export function releaseLabel(release: z.infer<typeof storeItem>['release']) {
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

export async function steamItems(appIds: number[], country: string, detail: 'prices' | 'assets' | 'discovery' = 'prices') {
  const url = new URL('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/')
  url.searchParams.set('input_json', JSON.stringify({
    ids: appIds.map(appid => ({appid})),
    context: {country_code: country, language: 'english'},
    data_request: {
      include_assets: detail !== 'prices', include_release: true,
      ...(detail === 'discovery' && {include_basic_info: true, include_tag_count: 20}),
    },
  }))
  const response = await fetch(url, {signal: AbortSignal.timeout(2500), redirect: 'error'})
  if (!response.ok) throw new Error()
  const data = z.object({response: z.object({store_items: z.array(storeItem)})}).parse(await response.json())
  return data.response.store_items
}

export function storeDetails(item: z.infer<typeof storeItem>) {
  const path = item.assets?.library_capsule
  const cover = steamCover(item.id, path && /^[a-z0-9_/-]+\.(jpg|png|webp)$/i.test(path) ? path : undefined)
  return {cover, release: releaseLabel(item.release)}
}

async function loadStoreDetails(games: Wish[]) {
  const items = await steamItems(games.flatMap(game => game.appId ?? []), 'US', 'assets')
  for (const item of items) {
    const game = games.find(game => game.appId === item.id)
    if (game) Object.assign(game, storeDetails(item))
  }
}

async function steamResults(params: Record<string, string>, country: string) {
  const url = new URL('https://store.steampowered.com/search/results/')
  // Steam's game-only filter excludes soundtracks, DLC and software.
  url.search = new URLSearchParams({ ...params, category1: '998', json: '1', l: 'english', cc: country.toLowerCase() }).toString()
  const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'error' })
  if (!response.ok) throw new Error()
  const { items } = results.parse(await response.json())
  // The store includes the app ID only in the logo URL.
  return items.map(item => ({
    appId: Number(item.logo.match(/\/apps\/(\d{1,10})\//)?.[1]),
    title: item.name.replaceAll('&amp;', '&').trim(),
  }))
}

export async function mostWishlisted() {
  const games = await steamResults({ filter: 'popularwishlist', count: '100' }, 'US')
  const ids = new Set([...upcoming, ...games].map(game => game.appId).filter(Boolean))
  return steamItems([...ids].slice(0, 100), 'US', 'discovery')
}

export async function steamProducts(term: string, country = 'US') {
  const games: Wish[] = []
  for (const { appId, title } of await steamResults({term}, country)) {
    if (!appId || !title || title.length > 256) continue
    games.push({ appId, title, cover: steamCover(appId) })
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
  const cache = requestCache<Wish[]>(256, 5 * 60_000, games => games.length > 0)
  const limit = limitRequests(db, 'search', {
    limit: 30,
    standardHeaders: false,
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
      const games = await cache.load(platform + ':' + data.toLowerCase(), () =>
        platform === 'PSN' ? searchPsn(data) : searchSteam(data))
      if (games.length) res.set('Cache-Control', 'public, max-age=300')
      res.json({ games })
    } catch {
      res.status(502).json({ error: platform + ' search is unavailable. Try again later or add the game manually.' })
    }
  })
}
