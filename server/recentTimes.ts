import { readFile, rename, stat, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { createGunzip, gunzipSync } from 'node:zlib'
import { JSONParser } from '@streamparser/json-node'
import { steamCover } from '../catalog.ts'
import type { DiscoveryGame, GameStats, GameTimes } from '../shared.ts'
import { excludedFromDiscovery, mergeReleases, upcomingGames } from './discovery.ts'
import { baseTitle, catalogVersion, normalizeTitle, type TagIndex } from './times.ts'

const dataset = 'https://github.com/leinstay/steamdb/releases/latest/download/steamdb.min.json.gz'
const cache = 'data/recent-catalog.json'
const gameUrl = /^https:\/\/howlongtobeat\.com\/game(?:\/|\?id=)(\d+)\/?$/
const day = 24 * 60 * 60 * 1000
export type RecentCatalog = { version: number, times: Record<string, GameTimes>, tags: TagIndex, discovery: DiscoveryGame[] }
type Model = {through: string, neighbors: Record<number, GameStats['neighbors']>, acclaim: Record<string, number>}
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
  refreshAfter = current?.version === catalogVersion ? mtimeMs + day : 0
}

export async function fetchRecentTimes() {
  const response = await fetch(dataset, { signal: AbortSignal.timeout(120_000) })
  if (!response.ok || !response.body) throw new Error('Catalog unavailable')

  const model = await readFile(new URL('./recommendations.json.gz', import.meta.url))
  const {through, neighbors, acclaim}: Model = JSON.parse(gunzipSync(model).toString())
  const upcoming = upcomingGames().catch(() => [])
  const times: Record<string, GameTimes> = Object.create(null)
  const tags = new Map<string, string>()
  for (const [title, score] of Object.entries(acclaim)) {
    const key = 'acclaim:' + normalizeTitle(title)
    tags.set(key, tags.has(key) ? '' : String(score))
  }
  const codes = new Map<string, number>()
  const seen = new Set<string>()
  const aliases = new Map<string, string>()
  const candidates: (DiscoveryGame & {stats: {reviews: number, positive: number}})[] = []
  const parser = new JSONParser({ paths: ['$.*'], keepStack: false })
  await pipeline(response.body, createGunzip(), parser, async rows => {
    for await (const { value } of rows) {
      const title = normalizeTitle(value.name)
      const unique = title && !seen.has(title)
      if (unique) seen.add(title)
      else {
        delete times[title]
        // An ambiguous exact match must also block the edition fallback.
        if (title) tags.set(title, '')
      }
      const base = baseTitle(value.name)
      if (base && base !== title) aliases.set(base, aliases.has(base) ? '' : title)

      const steamId = Number.isSafeInteger(value.steam_appid) && value.steam_appid > 0 ? value.steam_appid : undefined
      const {steam_reviews_count: reviews, steam_reviews_percent: positive, igdb_user_score: rating} = value
      const igdb = Number.isFinite(rating) && rating > 0 && rating <= 100 ? rating : undefined
      const score = tags.get('acclaim:' + title) ?? tags.get('acclaim:' + base)
      const praise = score ? Number(score) : undefined
      const studio = typeof value.developers?.[0] === 'string' ?
        value.developers[0].replace(/\s+/g, ' ').trim().slice(0, 100) : undefined
      const links = steamId && neighbors[steamId]
      const coldStart = !links && value.release_date > through ? true : undefined
      const stats = steamId && Number.isSafeInteger(reviews) && reviews > 0 &&
        Number.isFinite(positive) && positive >= 0 && positive <= 100 ?
        {reviews, positive, igdb, studio, acclaim: praise, coldStart} : undefined
      const genres: string[] = Array.isArray(value.genres) ? value.genres : []
      const popular: string[] = Array.isArray(value.tags) ? value.tags : []
      // Preserve the order of community tags. Generic store genres fill gaps at the end.
      const labels = [...new Set([...popular.slice(0, 20), ...genres].filter(tag => typeof tag === 'string' && tag))]
      if (labels.length || stats) {
        const tagCodes = labels.map(label => {
          if (!codes.has(label)) codes.set(label, codes.size)
          return codes.get(label)
        }).join(',')
        // Store tags and review data once per app. Title rows point to the app row.
        if (unique) tags.set(title, steamId ? 'steam:' + steamId : tagCodes)
        if (steamId) {
          tags.set('steam:' + steamId, stats
            ? [tagCodes, reviews, positive, igdb, studio, links && JSON.stringify(links), praise, coldStart ? 1 : ''].join('\t')
            : tagCodes)
        }
      }

      const id = Number(gameUrl.exec(value.hltb_url)?.[1])
      const main = minutes(value.hltb_main_hours)
      const complete = minutes(value.hltb_complete_hours)
      if (Number.isSafeInteger(id) && id > 0 && (main || complete)) {
        const entry = { id, main, extra: null, complete }
        if (unique) times[title] = entry
        if (steamId) times['steam:' + steamId] = entry
      }

      if (!steamId || !title || value.name.length > 256 || !stats ||
          stats.reviews < 1000 || stats.positive < 80 || labels.length < 2) continue
      if (value.price_usd == null && !labels.some(label => /^free to play$/i.test(label))) continue
      if (excludedFromDiscovery(value.name, labels)) continue

      const genre = genres.find(tag => !/^(indie|early access|free to play)$/i.test(tag)) ?? labels[0]
      candidates.push({
        appId: steamId, title: value.name.trim(), hours: main ? main / 60 : null, genre,
        cover: steamCover(steamId), tags: labels, stats,
      })
    }
  })
  if (!Object.keys(times).length) throw new Error('Missing game times')
  for (const [base, title] of aliases) {
    const row = tags.get(title)
    if (row && !seen.has(base)) tags.set(base, row)
  }
  const rows = [...tags].map(([key, value]) => key + '\t' + value).sort()
  candidates.sort((a, b) => b.stats.reviews - a.stats.reviews)
  const discovery = candidates.slice(0, 1000)
  // Leave room for well-liked games in less common categories.
  const coverage = new Map<string, number>()
  for (const game of discovery) {
    for (const tag of game.tags.slice(0, 3)) coverage.set(tag, (coverage.get(tag) ?? 0) + 1)
  }
  for (const game of candidates.slice(1000).sort((a, b) => b.stats.positive - a.stats.positive)) {
    if (discovery.length >= 1500 || game.stats.positive < 90) break
    const tags = game.tags.slice(0, 3)
    if (tags.every(tag => (coverage.get(tag) ?? 0) >= 4)) continue
    discovery.push(game)
    for (const tag of tags) coverage.set(tag, (coverage.get(tag) ?? 0) + 1)
  }
  return {
    version: catalogVersion, times, tags: { names: [...codes.keys()], rows },
    discovery: mergeReleases(discovery, await upcoming),
  }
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
