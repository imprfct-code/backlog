import type { Express } from 'express'
import { z } from 'zod'
import { validCover } from '../catalog.ts'
import type { GameInfo } from '../shared.ts'
import { tierKey } from '../tiers.ts'
import type { Database } from './database.ts'
import { limitRequests } from './limits.ts'
import { psnProducts, storeCover } from './psn.ts'
import { steamProducts } from './search.ts'
import { lookupTime, type TimeLoader } from './times.ts'

const input = z.object({
  title: z.string().trim().min(1).max(256),
  steamId: z.string().regex(/^[1-9]\d{0,9}$/).optional(),
  store: z.enum(['Steam', 'PSN']).default('Steam'),
})
const steamData = z.object({
  short_description: z.string().optional(),
  developers: z.array(z.string()).optional(),
  publishers: z.array(z.string()).optional(),
  release_date: z.object({date: z.string()}).optional(),
  genres: z.array(z.object({description: z.string()})).optional(),
  screenshots: z.array(z.object({path_full: z.string()})).optional(),
  header_image: z.string().optional(),
})

function text(value?: string) {
  return value?.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    .replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&').replaceAll('&nbsp;', ' ').trim()
}

async function steamInfo(title: string, steamId?: string): Promise<GameInfo | undefined> {
  const id = steamId ?? (await steamProducts(title)).find(game => tierKey(game.title) === tierKey(title))?.appId
  if (!id) return
  const response = await fetch('https://store.steampowered.com/api/appdetails?appids=' + id + '&l=english&cc=us',
    {signal: AbortSignal.timeout(4500), redirect: 'error'})
  if (!response.ok) throw new Error()
  const result = z.record(z.string(), z.object({data: steamData.optional()})).parse(await response.json())
  const data = result[id]?.data
  if (!data) return
  const images = data.screenshots?.map(item => item.path_full) ?? []
  if (!images.length && data.header_image) images.push(data.header_image)
  return {
    cover: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/' + id + '/library_600x900.jpg',
    description: text(data.short_description),
    publisher: data.publishers?.join(', '),
    developer: data.developers?.join(', '),
    release: data.release_date?.date,
    genre: data.genres?.map(game => game.description).join(' · '),
    screenshots: images.filter(validCover).slice(0, 6),
    store: 'https://store.steampowered.com/app/' + id + '/',
  }
}

async function psnInfo(title: string): Promise<GameInfo | undefined> {
  const item = (await psnProducts(title)).find(game => tierKey(game.name) === tierKey(title))
  if (!item) return
  const store = 'https://store.playstation.com/en-us/' + item.__typename.toLowerCase() + '/' + item.id
  const screenshots = item.media?.filter(media => media.type === 'IMAGE' && media.role === 'SCREENSHOT' && media.url)
    .map(media => media.url).slice(0, 6) ?? []
  const result: GameInfo = {store, screenshots, cover: storeCover(item.media)}
  const response = await fetch(store, {signal: AbortSignal.timeout(4500), redirect: 'error'}).catch(() => null)
  if (!response?.ok) return result
  const html = await response.text()
  const overview = html.match(/data-qa="mfe-game-overview#description"[^>]*>(.*?)<\/p>/s)?.[1]
  result.description = text(overview)?.split(/\n\s*\n/).slice(0, 2).join('\n\n')
  for (const match of html.matchAll(/data-qa="gameInfo#releaseInformation#(releaseDate|publisher|genre)-value"[^>]*>(.*?)<\/(?:dd|div|span)>/gs)) {
    if (match[1] === 'releaseDate') result.release = text(match[2])
    if (match[1] === 'publisher') result.publisher = text(match[2])
    if (match[1] === 'genre') result.genre = text(match[2])
  }
  return result
}

export function registerGameInfo(app: Express, db: Database, loadTimes: TimeLoader) {
  const cache = new Map<string, {value: GameInfo, expires: number}>()
  const limit = limitRequests(db, 'game-info', {
    limit: 60, windowMs: 60_000, message: 'Too many requests. Try again in a minute.',
  })
  app.get('/api/game-info', limit, async (req, res) => {
    const {data} = input.safeParse(req.query)
    if (!data) {
      res.status(400).json({error: 'Check the game title.'})
      return
    }
    const {title, steamId, store} = data
    const key = JSON.stringify(data)
    const cached = cache.get(key)
    if (cached && cached.expires > Date.now()) {
      res.json(cached.value)
      return
    }
    const [index, product] = await Promise.all([
      loadTimes(),
      (store === 'PSN' ? psnInfo(title) : steamInfo(title, steamId)).catch(() => undefined),
    ])
    const times = index && lookupTime(index.times, title, steamId)
    const psn = store === 'PSN' ? product : undefined
    const steam = store === 'Steam' ? product : !psn?.description ? await steamInfo(title, steamId).catch(() => undefined) : undefined
    const info: GameInfo = {
      ...steam, ...psn, description: psn?.description || steam?.description,
      screenshots: psn?.screenshots.length ? psn.screenshots : steam?.screenshots ?? [],
      times: times ?? undefined,
    }
    if (info.description) {
      if (cache.size >= 256) cache.delete(cache.keys().next().value!)
      cache.set(key, {value: info, expires: Date.now() + 3_600_000})
    }
    res.json(info)
  })
}
