import { readFile, rename, stat, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'
import { JSONParser } from '@streamparser/json-node'
import type { GameTimes } from '../shared.ts'
import { normalizeTitle } from './times.ts'

const dataset = 'https://github.com/leinstay/steamdb/releases/latest/download/steamdb.min.json.gz'
const cache = 'data/recent-times.json'
const gameUrl = /^https:\/\/howlongtobeat\.com\/game(?:\/|\?id=)(\d+)\/?$/
const day = 24 * 60 * 60 * 1000
let current = new Map<string, GameTimes>()
let refreshAfter = 0
let loading: Promise<void> | undefined
let refreshing: Promise<void> | undefined

function minutes(hours: unknown) {
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0) return null
  return Math.max(1, Math.round(hours * 60))
}

async function loadCache() {
  const { mtimeMs } = await stat(cache)
  current = new Map(JSON.parse(await readFile(cache, 'utf8')))
  if (current.size) refreshAfter = mtimeMs + day
}

export async function fetchRecentTimes() {
  const response = await fetch(dataset, { signal: AbortSignal.timeout(120_000) })
  if (!response.ok || !response.body) throw new Error('Catalog unavailable')

  const index = new Map<string, GameTimes>()
  const seen = new Set<string>()
  const parser = new JSONParser({ paths: ['$.*'], keepStack: false })
  await pipeline(response.body, createGunzip(), parser, async rows => {
    for await (const { value } of rows) {
      const title = normalizeTitle(value.name)
      const unique = title && !seen.has(title)
      if (unique) seen.add(title)
      else index.delete(title)

      const id = Number(gameUrl.exec(value.hltb_url)?.[1])
      if (!Number.isSafeInteger(id) || id <= 0) continue
      const main = minutes(value.hltb_main_hours)
      const complete = minutes(value.hltb_complete_hours)
      if (!main && !complete) continue
      const times = { id, main, extra: null, complete }
      if (unique) index.set(title, times)
      if (Number.isSafeInteger(value.steam_appid) && value.steam_appid > 0) {
        index.set(`steam:${value.steam_appid}`, times)
      }
    }
  })
  if (!index.size) throw new Error('Missing game times')
  return index
}

async function refresh() {
  const index = await fetchRecentTimes()
  current = index
  refreshAfter = Date.now() + day
  const temp = `${cache}.${process.pid}.tmp`
  await writeFile(temp, JSON.stringify([...index]))
  await rename(temp, cache)
}

export async function recentTimes(): Promise<Map<string, GameTimes>> {
  await (loading ??= loadCache().catch(() => {}))
  if (Date.now() >= refreshAfter) {
    refreshing ??= refresh().catch(() => {
      refreshAfter = Date.now() + 15 * 60 * 1000
    }).finally(() => {
      refreshing = undefined
    })
    if (!current.size) await refreshing
  }
  return current
}
