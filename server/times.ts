import { readFile, rename, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { parse } from 'csv-parse'
import type { Express } from 'express'
import { z } from 'zod'
import type { GameTimes } from '../shared.ts'
import { normalizeTitle, recentTimes } from './recentTimes.ts'

const dataset = 'https://raw.githubusercontent.com/johagan94/hltb-dataset-plugin/main/dataset/hltb_dataset.csv'
const cache = 'data/hltb-2026-03-27.json'
const gameTitle = z.string().min(1).max(256)
const request = z.strictObject({
  titles: z.array(gameTitle).max(20_000),
  steamIds: z.record(gameTitle, z.string().regex(/^[1-9]\d{0,9}$/)).optional(),
})

type Titles = Map<string, { year: string; times: GameTimes }[]>
type History = { byTitle: Titles; byId: Map<number, GameTimes> }

function minutes(hours: string) {
  const value = Number(hours)
  return Number.isFinite(value) && value > 0 ? Math.max(1, Math.round(value * 60)) : null
}

async function loadHistory(): Promise<History> {
  const byTitle = await loadTitles()
  const byId = new Map<number, GameTimes>()
  for (const entries of byTitle.values()) {
    for (const { times } of entries) byId.set(times.id, times)
  }
  return { byTitle, byId }
}

async function loadTitles(): Promise<Titles> {
  try {
    return new Map(JSON.parse(await readFile(cache, 'utf8')))
  } catch {
    // Rebuild a missing or incomplete cache from the public snapshot.
  }

  const response = await fetch(dataset, { signal: AbortSignal.timeout(45_000) })
  if (!response.ok || !response.body) throw new Error('Dataset unavailable')
  const index: Titles = new Map()
  await pipeline(response.body, parse({ columns: true, bom: true }), async rows => {
    for await (const row of rows) {
      if (row.type === 'omit' || row.type === 'delay') continue
      const times = {
        id: Number(row.id),
        main: minutes(row.main_story),
        extra: minutes(row.main_plus_sides),
        complete: minutes(row.completionist),
      }
      if (!times.id || !(times.main || times.extra || times.complete)) continue
      const key = normalizeTitle(row.name)
      if (!key) continue
      const matches = index.get(key) ?? []
      matches.push({ year: row.release_year, times })
      index.set(key, matches)
    }
  })
  if (!index.size) throw new Error('Missing game times')
  const temp = `${cache}.${process.pid}.tmp`
  await writeFile(temp, JSON.stringify([...index]))
  await rename(temp, cache)
  return index
}

function historicalMatch(titles: Titles, title: string) {
  let entries = titles.get(normalizeTitle(title))
  const year = /\((\d{4})\)\s*$/.exec(title)
  if (!entries && year) {
    const base = normalizeTitle(title.slice(0, year.index))
    entries = titles.get(base)?.filter(entry => entry.year === year[1])
  }
  return entries?.length === 1 ? entries[0].times : undefined
}

function lookup(
  history: History | undefined,
  recent: Map<string, GameTimes> | undefined,
  title: string,
  steamId?: string,
) {
  const steamMatch = steamId ? recent?.get(`steam:${steamId}`) : undefined
  const fresh = steamMatch ?? recent?.get(normalizeTitle(title))
  if (!fresh) return history && historicalMatch(history.byTitle, title)

  const previous = history?.byId.get(fresh.id)
  if (!previous) return fresh
  return {
    id: fresh.id,
    main: fresh.main ?? previous.main,
    extra: fresh.extra ?? previous.extra,
    complete: fresh.complete ?? previous.complete,
  }
}

export function registerTimes(app: Express) {
  let loading: Promise<History | undefined> | undefined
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

    loading ??= loadHistory().catch(() => {
      loading = undefined
      return undefined
    })
    const [history, recent] = await Promise.all([loading, recentTimes().catch(() => undefined)])
    if (!history?.byId.size && !recent?.size) {
      res.status(503).json({ error: 'Could not load HowLongToBeat estimates. Try again later.' })
      return
    }
    const times: Record<string, GameTimes> = Object.create(null)
    for (const title of data.titles) {
      const result = lookup(history, recent, title, data.steamIds?.[title])
      if (result) times[title] = result
    }
    res.json({ times })
  })
}
