import { gunzipSync } from 'node:zlib'
import type { Express } from 'express'
import { z } from 'zod'
import type { GameTimes } from '../shared.ts'

const gameTitle = z.string().min(1).max(256)
const request = z.strictObject({
  titles: z.array(gameTitle).max(20_000),
  steamIds: z.record(gameTitle, z.string().regex(/^[1-9]\d{0,9}$/)).optional(),
})

export type TimeIndex = Record<string, GameTimes | null>
export type TagIndex = { names: string[], rows: string[] }
export type TimeData = { times: TimeIndex, tags?: TagIndex }
export type TimeLoader = () => Promise<TimeData | undefined>

export function normalizeTitle(title: string) {
  return title.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}+]/gu, '')
}

export function lookupTime(index: TimeIndex, title: string, steamId?: string) {
  const steam = steamId && index['steam:' + steamId]
  if (steam) return steam
  const key = normalizeTitle(title)
  if (key in index) return index[key]
  const year = /\((\d{4})\)\s*$/.exec(title)
  if (year) return index[normalizeTitle(title.slice(0, year.index)) + ':' + year[1]]
}

// Keep the full catalog as sorted text. Only expand tags for requested games.
function lookupTags({ names, rows }: TagIndex, id: string) {
  const key = id + '\t'
  let start = 0
  let end = rows.length
  while (start < end) {
    const mid = Math.floor((start + end) / 2)
    if (rows[mid] < key) start = mid + 1
    else end = mid
  }
  const row = rows[start]
  if (row?.startsWith(key)) return row.slice(key.length).split(',').map(code => names[Number(code)])
}

export function assetTimes(assets: { fetch(url: string): Promise<Pick<Response, 'ok' | 'arrayBuffer'>> }): TimeLoader {
  let loading: Promise<TimeData | undefined> | undefined
  async function read(file: string) {
    const asset = await assets.fetch('https://assets.local/_times/' + file)
    if (!asset.ok) throw new Error('Missing catalog data')
    return gunzipSync(new Uint8Array(await asset.arrayBuffer())).toString()
  }
  async function loadTags(): Promise<TagIndex> {
    const rows = (await read('tags.bin')).split('\n')
    const names = JSON.parse(rows.shift()!)
    return { names, rows }
  }
  async function load() {
    const times: TimeIndex = Object.setPrototypeOf(JSON.parse(await read('index.bin')), null)
    const tags = await loadTags().catch(() => undefined)
    return { times, tags }
  }
  return () => loading ??= load().catch(() => {
    loading = undefined
    return undefined
  })
}

export function registerTimes(app: Express, loadTimes: TimeLoader) {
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

    const index = await loadTimes()
    if (!index) {
      res.status(503).json({ error: 'Could not load HowLongToBeat estimates. Try again later.' })
      return
    }
    const times: Record<string, GameTimes> = Object.create(null)
    const tags: Record<string, string[]> | undefined = index.tags && Object.create(null)
    for (const title of data.titles) {
      const steamId = data.steamIds?.[title]
      const result = lookupTime(index.times, title, steamId)
      if (result) times[title] = result
      if (index.tags && tags) {
        const steam = steamId && lookupTags(index.tags, 'steam:' + steamId)
        const labels = steam || lookupTags(index.tags, normalizeTitle(title))
        if (labels) tags[title] = labels
      }
    }
    res.json({ times, tags })
  })
}
