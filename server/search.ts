import type { Express } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'

const query = z.string().trim().min(1).max(100)
const results = z.object({
  items: z.array(z.object({ name: z.string(), logo: z.string() })),
})

async function searchSteam(term: string) {
  const url = new URL('https://store.steampowered.com/search/results/')
  // Steam's game-only filter excludes soundtracks, DLC and software.
  url.search = new URLSearchParams({ term, category1: '998', json: '1', l: 'english', cc: 'us' }).toString()
  const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'error' })
  if (!response.ok) throw new Error()
  const { items } = results.parse(await response.json())
  const games = []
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

export function registerSearch(app: Express) {
  const limit = rateLimit({
    limit: 30,
    windowMs: 60_000,
    legacyHeaders: false,
    standardHeaders: 'draft-8',
    message: { error: 'Too many searches. Try again in a minute.' },
  })

  app.get('/api/search', limit, async (req, res) => {
    const { data } = query.safeParse(req.query.q)
    if (!data) {
      res.status(400).json({ error: 'Enter a game title of up to 100 characters.' })
      return
    }
    try {
      res.json({ games: await searchSteam(data) })
    } catch {
      res.status(502).json({ error: 'Steam search is unavailable. Try again later or add the game manually.' })
    }
  })
}
