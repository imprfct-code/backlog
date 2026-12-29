import { z } from 'zod'
import type { DiscoveryGame } from '../shared.ts'
import { releaseDate } from '../wishlist.ts'
import { mostWishlisted, storeDetails } from './search.ts'

export function excludedFromDiscovery(title: string, labels: string[]) {
  return /\b(?:demo|dlc|playtest|soundtrack|hentai|prologue)\b/i.test(title) ||
    labels.slice(0, 5).some(tag => /^(?:software|movie|documentary)$/i.test(tag)) ||
    labels.some(tag => /^(?:hentai|nudity|sexual content|nsfw|adult only)$/i.test(tag))
}

export async function upcomingGames() {
  const [items, response] = await Promise.all([
    mostWishlisted(),
    fetch('https://store.steampowered.com/tagdata/populartags/english', {signal: AbortSignal.timeout(5000), redirect: 'error'}),
  ])
  if (!response.ok) throw new Error('Steam tags unavailable')
  const labels = z.array(z.object({tagid: z.number(), name: z.string()})).parse(await response.json())
  const names = new Map(labels.map(tag => [tag.tagid, tag.name]))
  const games: DiscoveryGame[] = []
  for (const item of items) {
    const title = item.name?.trim()
    if (!item.visible || !title || title.length > 256) continue
    const {cover, release} = storeDetails(item)
    if (!releaseDate(release)) continue
    const tags = (item.tagids ?? []).map(id => names.get(id)).filter(tag => tag !== undefined)
    if (tags.length < 3 || excludedFromDiscovery(title, tags)) continue
    const studio = item.basic_info?.developers?.[0]?.name.trim().slice(0, 100)
    const genre = tags.find(tag => !/^(?:singleplayer|multiplayer|online co-op|co-op|indie|free to play|early access)$/i.test(tag))
    games.push({
      appId: item.id, title, cover, release, hours: null, genre: genre ?? tags[0], tags,
      stats: {appId: item.id, studio, coldStart: true},
    })
  }
  return games
}

export function mergeReleases(games: DiscoveryGame[], future: DiscoveryGame[]) {
  if (!future.length) return games
  const unreleased = new Set(future.map(game => game.appId))
  return [...games.filter(game => !game.release && !unreleased.has(game.appId)), ...future]
}
