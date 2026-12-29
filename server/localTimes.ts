import { readFile, rename, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { parse } from 'csv-parse'
import type { GameTimes } from '../shared.ts'
import { recentTimes, type RecentCatalog } from './recentTimes.ts'
import { normalizeTitle, type TimeData, type TimeIndex } from './times.ts'

const dataset = 'https://raw.githubusercontent.com/johagan94/hltb-dataset-plugin/main/dataset/hltb_dataset.csv'
const cache = 'data/hltb-2026-03-27-v3.json'
// Titles renamed since the historical snapshot, keyed by HowLongToBeat ID.
const renamed = new Map([[155676, 'Hela: of Mice & Magic']])
type Titles = Map<string, { year: string, times?: GameTimes, genres?: string, studio?: string }[]>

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
      const timed = times.main || times.extra || times.complete
      if (!times.id || (!timed && !row.genres)) continue
      const key = normalizeTitle(row.name)
      if (!key) continue
      const studio = row.developer?.split(',')[0].replace(/\s+/g, ' ').trim().slice(0, 100)
      const entry = { year: row.release_year, times: timed ? times : undefined, genres: row.genres || undefined, studio }
      const alias = renamed.get(times.id)
      for (const name of alias ? [key, normalizeTitle(alias)] : [key]) {
        const matches = index.get(name) ?? []
        matches.push(entry)
        index.set(name, matches)
      }
    }
  })
  if (!index.size) throw new Error('Missing game times')
  return index
}

export function indexTimes(titles: Titles | undefined, recent: RecentCatalog | undefined) {
  if (!titles?.size && !recent) return undefined

  const index: TimeIndex = Object.create(null)
  const byId = new Map<number, GameTimes>()
  const rows = recent?.tags.rows.slice() ?? []
  const codes = new Map(recent?.tags.names.map((name, i) => [name, i]))
  for (const [key, entries] of titles ?? []) {
    // Keep ambiguous titles out of the genre fallback, including console editions.
    if (entries.length === 1 && entries[0].genres) {
      const genres = entries[0].genres.split(',').map(name => name.trim()).filter(Boolean)
      const ids = genres.map(genre => {
        if (!codes.has(genre)) codes.set(genre, codes.size)
        return codes.get(genre)
      })
      if (ids.length) rows.push(['genres:' + key, ids.join(','), entries[0].studio].join('\t'))
    }
    for (const { year, times } of entries) {
      if (!times) continue
      byId.set(times.id, times)
      index[key] = key in index ? null : times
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
  const tags = rows.length ? {names: [...codes.keys()], rows: rows.sort()} : undefined
  return { times: index, tags, discovery: recent?.discovery }
}

let loading: Promise<Titles | undefined> | undefined
let cached: { titles?: Titles; recent?: RecentCatalog; index?: TimeData } | undefined

async function loadIndex() {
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

export const loadLocalTimes = {
  times: async () => (await loadIndex())?.times,
  tags: async () => (await loadIndex())?.tags,
  discovery: async () => (await recentTimes())?.discovery,
}
