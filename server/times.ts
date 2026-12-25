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
export type TimeLoader = () => Promise<TimeIndex | undefined>

export function normalizeTitle(title: string) {
  return title.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}+]/gu, '')
}

function lookup(index: TimeIndex, title: string, steamId?: string) {
  const steam = steamId && index['steam:' + steamId]
  if (steam) return steam
  const key = normalizeTitle(title)
  if (key in index) return index[key]
  const year = /\((\d{4})\)\s*$/.exec(title)
  if (year) return index[normalizeTitle(title.slice(0, year.index)) + ':' + year[1]]
}

export function assetTimes(assets: { fetch(url: string): Promise<Pick<Response, 'ok' | 'arrayBuffer'>> }): TimeLoader {
  let loading: Promise<TimeIndex | undefined> | undefined
  async function load() {
    const asset = await assets.fetch('https://assets.local/_times/index.bin')
    if (!asset.ok) throw new Error('Missing game times')
    const bytes = gunzipSync(new Uint8Array(await asset.arrayBuffer()))
    return Object.setPrototypeOf(JSON.parse(bytes.toString()), null) as TimeIndex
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
    for (const title of data.titles) {
      const result = lookup(index, title, data.steamIds?.[title])
      if (result) times[title] = result
    }
    res.json({ times })
  })
}
