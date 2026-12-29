import type { Express } from 'express'
import { z } from 'zod'
import { requestCache } from '../cache.ts'
import { steamCover, validCover } from '../catalog.ts'
import type { GameInfo } from '../shared.ts'
import { tierKey } from '../tiers.ts'
import type { Database } from './database.ts'
import { limitRequests } from './limits.ts'
import { psnProducts, storeCover } from './psn.ts'
import { steamProducts } from './search.ts'
import { lookupMetadata, lookupTime, type TimeLoader } from './times.ts'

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
  screenshots: z.array(z.object({path_full: z.string(), path_thumbnail: z.string().optional()})).optional(),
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
  const screenshots: string[] = []
  const previews: Record<string, string> = {}
  for (const {path_full, path_thumbnail} of data.screenshots ?? []) {
    if (!path_full || !validCover(path_full)) continue
    screenshots.push(path_full)
    if (path_thumbnail && validCover(path_thumbnail)) {
      previews[path_full] = path_thumbnail.replace('https://shared.akamai.steamstatic.com/', 'https://shared.fastly.steamstatic.com/')
    }
    if (screenshots.length === 6) break
  }
  if (!screenshots.length && data.header_image && validCover(data.header_image)) screenshots.push(data.header_image)
  return {
    cover: steamCover(Number(id)),
    description: text(data.short_description),
    publisher: data.publishers?.join(', '),
    developer: data.developers?.join(', '),
    release: data.release_date?.date,
    genre: data.genres?.map(game => game.description).join(', '),
    screenshots, previews,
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

export function registerGameInfo(app: Express, db: Database, load: TimeLoader) {
  const cache = requestCache<GameInfo>(256, 60 * 60_000, info => !!info.description)
  const limit = limitRequests(db, 'game-info', {
    limit: 60, windowMs: 60_000, standardHeaders: false, message: 'Too many requests. Try again in a minute.',
  })
  app.get('/api/game-info', limit, async (req, res) => {
    const {data} = input.safeParse(req.query)
    if (!data) {
      res.status(400).json({error: 'Check the game title.'})
      return
    }
    const {title, steamId, store} = data
    const key = JSON.stringify([store, steamId, title.toLowerCase()])
    const info = await cache.load(key, async () => {
      const [index, tags, product] = await Promise.all([
        load.times(), load.tags(),
        (store === 'PSN' ? psnInfo(title) : steamInfo(title, steamId)).catch(() => undefined),
      ])
      const times = index && lookupTime(index, title, steamId)
      const metadata = tags && lookupMetadata(tags, title, steamId)
      const psn = store === 'PSN' ? product : undefined
      const steam = store === 'Steam' ? product : !psn?.description ? await steamInfo(title, steamId).catch(() => undefined) : undefined
      return {
        ...steam, ...psn, ...metadata, description: psn?.description || steam?.description,
        screenshots: psn?.screenshots.length ? psn.screenshots : steam?.screenshots ?? [],
        times: times ?? undefined,
      }
    })
    if (info.description) res.set('Cache-Control', 'public, max-age=3600')
    res.json(info)
  })
}
