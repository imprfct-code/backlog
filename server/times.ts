import { gunzipSync } from 'node:zlib'
import type { Express } from 'express'
import { z } from 'zod'
import type { DiscoveryGame, GameStats, GameTimes } from '../shared.ts'
import { tierKey } from '../tiers.ts'

export const catalogVersion = 10
const gameTitle = z.string().min(1).max(256)
const request = z.strictObject({
  titles: z.array(gameTitle).max(20_000),
  steamIds: z.record(gameTitle, z.string().regex(/^[1-9]\d{0,9}$/)).optional(),
})

export type TimeIndex = Record<string, GameTimes | null>
export type PendingTimes = Record<string, {id: number, slug: string}>
export type TagIndex = { names: string[], rows: string[] }
export type TimeData = { times: TimeIndex, pending: PendingTimes, tags?: TagIndex, discovery?: DiscoveryGame[] }
export type TimeLoader = {
  times(): Promise<TimeIndex | undefined>
  pending(): Promise<PendingTimes | undefined>
  tags(): Promise<TagIndex | undefined>
  discovery(): Promise<DiscoveryGame[] | undefined>
}

export function normalizeTitle(title: string) {
  return title.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}+]/gu, '')
}

export function baseTitle(title: string) {
  return normalizeTitle(tierKey(title.replace(/\s+\(\d{4}(?: edition)?\)$/i, '')
    .replace(/\b(?:(?:special|anniversary|enhanced|legacy|farewell) edition|remastered|the final cut)$/i, '')))
}

export function lookupTime(index: TimeIndex, title: string, steamId?: string) {
  const steam = steamId && index['steam:' + steamId]
  if (steam) return steam
  const key = normalizeTitle(title)
  if (key in index) return index[key]
  const year = /\((\d{4})\)\s*$/.exec(title)
  if (year) return index[normalizeTitle(title.slice(0, year.index)) + ':' + year[1]]
}

// Keep the full catalog as sorted text. Only expand metadata for requested games.
function tagRow({ rows }: TagIndex, id: string) {
  const key = id + '\t'
  let start = 0
  let end = rows.length
  while (start < end) {
    const mid = Math.floor((start + end) / 2)
    if (rows[mid] < key) start = mid + 1
    else end = mid
  }
  const row = rows[start]
  if (row?.startsWith(key)) return row.slice(key.length)
}

export function lookupMetadata(index: TagIndex, title: string, steamId?: string) {
  let app = steamId ? 'steam:' + steamId : undefined
  let row = app ? tagRow(index, app) : undefined
  if (row === undefined) {
    app = undefined
    const key = normalizeTitle(title)
    row = tagRow(index, key)
    if (row === undefined) {
      const base = baseTitle(title)
      if (base !== key) row = tagRow(index, base)
    }
    if (row?.startsWith('steam:')) {
      app = row
      row = tagRow(index, app)
    }
  }
  const [codes, reviews, positive, igdb, developer, links, praise, coldStart] = row?.split('\t') ?? []
  const labels = codes ? codes.split(',').map(code => index.names[Number(code)]) : []
  let studio = developer
  if (labels.length < 6) {
    const [genres, fallback] = tagRow(index, 'genres:' + normalizeTitle(title))?.split('\t') ?? []
    studio ||= fallback
    for (const code of genres?.split(',') ?? []) {
      const genre = index.names[Number(code)]
      if (!labels.includes(genre)) labels.push(genre)
    }
  }
  const acclaim = praise || (!reviews && tagRow(index, 'acclaim:' + normalizeTitle(title)))
  if (!labels.length && !reviews && !acclaim) return
  return {
    tags: labels.length ? labels : undefined,
    stats: reviews || acclaim || studio ? {
      reviews: reviews ? Number(reviews) : undefined, positive: positive ? Number(positive) : undefined,
      acclaim: acclaim ? Number(acclaim) : undefined,
      appId: app ? Number(app.slice(6)) : undefined,
      igdb: igdb ? Number(igdb) : undefined,
      studio: studio || undefined,
      coldStart: coldStart ? true : undefined,
      neighbors: links ? JSON.parse(links) as GameStats['neighbors'] : undefined,
    } : undefined,
  }
}

type Assets = {
  fetch(url: string, init: {headers: Record<string, string>}): Promise<Pick<Response, 'ok' | 'status' | 'headers' | 'arrayBuffer'>>
}

export function assetTimes(assets: Assets): TimeLoader {
  function cached<T>(file: string, parse: (text: string) => T) {
    let loading: Promise<T | undefined> | undefined
    let current: T | undefined
    let etag: string | null = null
    let expires = 0
    async function read() {
      const headers: Record<string, string> = {}
      if (etag) headers['If-None-Match'] = etag
      const asset = await assets.fetch('https://assets.local/_times/' + file, {headers})
      if (asset.status === 304) return current
      if (!asset.ok) throw new Error('Missing catalog data')
      current = parse(gunzipSync(new Uint8Array(await asset.arrayBuffer())).toString())
      etag = asset.headers.get('etag')
      return current
    }
    return async () => {
      if (Date.now() < expires) return current
      return loading ??= read().then(data => {
        expires = Date.now() + 6 * 60 * 60_000
        return data
      }).catch(() => {
        expires = Date.now() + 60_000
        return current
      }).finally(() => { loading = undefined })
    }
  }
  return {
    times: cached('index.bin', text => Object.setPrototypeOf(JSON.parse(text), null)),
    pending: cached('pending.bin', text => Object.setPrototypeOf(JSON.parse(text), null)),
    tags: cached('tags.bin', text => {
      const rows = text.split('\n')
      return { names: JSON.parse(rows.shift()!), rows }
    }),
    discovery: cached('discovery.bin', JSON.parse),
  }
}

export function registerTimes(app: Express, load: TimeLoader) {
  app.get('/api/discovery', async (_req, res) => {
    const games = await load.discovery() ?? []
    if (games.length) res.set('Cache-Control', 'public, max-age=300, s-maxage=3600')
    res.json({ games })
  })

  app.post('/api/times', async (req, res) => {
    const { data } = request.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Send up to 20,000 game titles and optional numeric Steam IDs.' })
      return
    }
    if (!data.titles.length) {
      res.json({ times: {} })
      return
    }

    const [index, metadata] = await Promise.all([load.times(), load.tags()])
    if (!index && !metadata) {
      res.status(503).json({ error: 'Could not load HowLongToBeat estimates. Try again later.' })
      return
    }
    const times: Record<string, GameTimes> = Object.create(null)
    const tags: Record<string, string[]> | undefined = metadata && Object.create(null)
    const stats: Record<string, GameStats> | undefined = metadata && Object.create(null)
    for (const title of data.titles) {
      const steamId = data.steamIds?.[title]
      const result = index && lookupTime(index, title, steamId)
      if (result) times[title] = result
      if (metadata && tags && stats) {
        const meta = lookupMetadata(metadata, title, steamId)
        if (meta?.tags) tags[title] = meta.tags
        if (meta?.stats) stats[title] = meta.stats
      }
    }
    res.json({ times, tags, stats })
  })
}
