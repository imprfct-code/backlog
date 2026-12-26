import { readFile, rename, stat, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'
import { JSONParser } from '@streamparser/json-node'
import type { GameTimes } from '../shared.ts'
import { normalizeTitle, type TagIndex } from './times.ts'

const dataset = 'https://github.com/leinstay/steamdb/releases/latest/download/steamdb.min.json.gz'
const cache = 'data/recent-catalog.json'
const gameUrl = /^https:\/\/howlongtobeat\.com\/game(?:\/|\?id=)(\d+)\/?$/
const day = 24 * 60 * 60 * 1000
export type RecentCatalog = { times: Record<string, GameTimes>, tags: TagIndex }
let current: RecentCatalog | undefined
let refreshAfter = 0
let loading: Promise<void> | undefined
let refreshing: Promise<void> | undefined

function minutes(hours: unknown) {
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0) return null
  return Math.max(1, Math.round(hours * 60))
}

async function loadCache() {
  const { mtimeMs } = await stat(cache)
  current = JSON.parse(await readFile(cache, 'utf8'))
  refreshAfter = mtimeMs + day
}

export async function fetchRecentTimes() {
  const response = await fetch(dataset, { signal: AbortSignal.timeout(120_000) })
  if (!response.ok || !response.body) throw new Error('Catalog unavailable')

  const times: Record<string, GameTimes> = Object.create(null)
  const tags = new Map<string, string>()
  const codes = new Map<string, number>()
  const seen = new Set<string>()
  const parser = new JSONParser({ paths: ['$.*'], keepStack: false })
  await pipeline(response.body, createGunzip(), parser, async rows => {
    for await (const { value } of rows) {
      const title = normalizeTitle(value.name)
      const unique = title && !seen.has(title)
      if (unique) seen.add(title)
      else {
        delete times[title]
        tags.delete(title)
      }

      const steamId = Number.isSafeInteger(value.steam_appid) && value.steam_appid > 0 ? value.steam_appid : undefined
      const genres = Array.isArray(value.genres) ? value.genres : []
      const popular = Array.isArray(value.tags) ? value.tags.slice(0, 10) : []
      const labels = [...new Set([...genres, ...popular].filter(tag => typeof tag === 'string' && tag))]
      if (labels.length) {
        const tagCodes = labels.map(label => {
          if (!codes.has(label)) codes.set(label, codes.size)
          return codes.get(label)
        }).join(',')
        if (unique) tags.set(title, tagCodes)
        if (steamId) tags.set('steam:' + steamId, tagCodes)
      }

      const id = Number(gameUrl.exec(value.hltb_url)?.[1])
      if (!Number.isSafeInteger(id) || id <= 0) continue
      const main = minutes(value.hltb_main_hours)
      const complete = minutes(value.hltb_complete_hours)
      if (!main && !complete) continue
      const entry = { id, main, extra: null, complete }
      if (unique) times[title] = entry
      if (steamId) times['steam:' + steamId] = entry
    }
  })
  if (!Object.keys(times).length) throw new Error('Missing game times')
  const rows = [...tags].map(([key, value]) => key + '\t' + value).sort()
  return { times, tags: { names: [...codes.keys()], rows } }
}

async function refresh() {
  const index = await fetchRecentTimes()
  current = index
  refreshAfter = Date.now() + day
  const temp = `${cache}.${process.pid}.tmp`
  await writeFile(temp, JSON.stringify(index))
  await rename(temp, cache)
}

export async function recentTimes() {
  await (loading ??= loadCache().catch(() => {}))
  if (Date.now() >= refreshAfter) {
    refreshing ??= refresh().catch(() => {
      refreshAfter = Date.now() + 15 * 60 * 1000
    }).finally(() => {
      refreshing = undefined
    })
    if (!current) await refreshing
  }
  return current
}
