import { readFile, rename, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { parse } from 'csv-parse'
import type { GameTimes } from '../shared.ts'
import { recentTimes, type RecentCatalog } from './recentTimes.ts'
import { normalizeTitle, type TimeData, type TimeIndex } from './times.ts'

const dataset = 'https://raw.githubusercontent.com/johagan94/hltb-dataset-plugin/main/dataset/hltb_dataset.csv'
const cache = 'data/hltb-2026-03-27.json'
type Titles = Map<string, { year: string; times: GameTimes }[]>

function minutes(hours: string) {
  const value = Number(hours)
  return Number.isFinite(value) && value > 0 ? Math.max(1, Math.round(value * 60)) : null
}

async function loadTitles(): Promise<Titles> {
  try {
    return new Map(JSON.parse(await readFile(cache, 'utf8')))
  } catch {
    // Rebuild a missing or incomplete cache from the public snapshot.
  }

  const index = await fetchTitles()
  const temp = `${cache}.${process.pid}.tmp`
  await writeFile(temp, JSON.stringify([...index]))
  await rename(temp, cache)
  return index
}

export async function fetchTitles(): Promise<Titles> {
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
  return index
}

export function indexTimes(titles: Titles | undefined, recent: RecentCatalog | undefined) {
  if (!titles?.size && !recent) return undefined

  const index: TimeIndex = Object.create(null)
  const byId = new Map<number, GameTimes>()
  for (const [key, entries] of titles ?? []) {
    // A duplicate title must not fall through to the release-year match.
    index[key] = entries.length === 1 ? entries[0].times : null
    for (const { year, times } of entries) {
      byId.set(times.id, times)
      const dated = key + ':' + year
      index[dated] = dated in index ? null : times
    }
  }
  for (const [key, fresh] of Object.entries(recent?.times ?? {})) {
    const previous = byId.get(fresh.id)
    index[key] = previous ? {
      id: fresh.id,
      main: fresh.main ?? previous.main,
      extra: fresh.extra ?? previous.extra,
      complete: fresh.complete ?? previous.complete,
    } : fresh
  }
  return { times: index, tags: recent?.tags }
}

let loading: Promise<Titles | undefined> | undefined
let cached: { titles?: Titles; recent?: RecentCatalog; index?: TimeData } | undefined

export async function loadLocalTimes() {
  loading ??= loadTitles().catch(() => {
    loading = undefined
    return undefined
  })
  const [titles, recent] = await Promise.all([loading, recentTimes().catch(() => undefined)])
  if (!cached || cached.titles !== titles || cached.recent !== recent) {
    cached = { titles, recent, index: indexTimes(titles, recent) }
  }
  return cached.index
}
