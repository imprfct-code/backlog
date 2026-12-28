import { resolveStatus } from '../shared'
import { monthKey } from '../activity'
import { catalog } from '../catalog'
import type { CatalogGame, Game, GameInput, GameTimes, Platform, PlayPlan, Status } from '../shared'

const hoursByCover = new Map(catalog.map(game => [game.cover, game.hours]))
const hoursByTitle = new Map(catalog.map(game => [game.title, game.hours]))

export function gameEstimate(
  game: Pick<GameInput, 'title' | 'cover' | 'hours'>,
  times: GameTimes | undefined,
  goal: PlayPlan['goal'] = 'main',
): { minutes: number, sourceId?: number } | undefined {
  const minutes = times?.[goal]
  if (goal === 'main') {
    // Catalog entries prefill hours. Only a personal estimate overrides the time lookup.
    const preset = hoursByCover.get(game.cover) ?? hoursByTitle.get(game.title)
    const hours = game.hours ?? preset
    if (hours && (!minutes || hours !== preset)) return {minutes: Math.round(hours * 60)}
  }
  if (minutes) return {minutes, sourceId: times.id}
}

export function timeLeft(game: Game, times?: GameTimes) {
  if (game.status !== 'Backlog' && game.status !== 'Playing' && game.status !== 'Paused') return
  const story = gameEstimate(game, times)
  if (story && story.minutes > game.minutes) return story.minutes - game.minutes
}

function searchKey(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}+#]/gu, '')
}

export function matchesTitle(title: string, query: string) {
  if (!query.trim()) return true
  const key = searchKey(title)
  return query.trim().split(/\s+/).every(word => {
    const term = searchKey(word)
    return term ? key.includes(term) : title.includes(word)
  })
}

export function newGame(entry?: Partial<CatalogGame>, platform: Platform = 'Steam'): GameInput {
  return {
    title: entry?.title ?? '',
    platform,
    cover: entry?.cover ?? '',
    hours: entry?.hours ?? null,
    genre: entry?.genre ?? '',
    minutes: 0,
    status: 'Backlog',
    statusMode: 'auto',
    favorite: false,
    notes: '',
  }
}

const examples: [Status, number, Platform?, boolean?][] = [
  ['Playing', 2345, 'Steam', true], ['Backlog', 0], ['Playing', 730, 'PSN'],
  ['Paused', 1080], ['Beaten', 3852, 'PSN', true], ['Backlog', 0, 'PSN'],
  ['Backlog', 0, 'PSN'], ['Beaten', 712], ['Playing', 1764, 'Steam', true],
  ['Paused', 834, 'PSN'], ['Beaten', 946, 'PSN'], ['Backlog', 0], ['Backlog', 0],
  ['Beaten', 142, 'PSN'], ['Backlog', 0], ['Beaten', 198], ['Dropped', 54],
  ['Backlog', 0], ['Backlog', 0, 'PSN'], ['Backlog', 0], ['Beaten', 1610, 'PSN'],
  ['Backlog', 0, 'PSN'], ['Paused', 420], ['Backlog', 0],
]

export const guestKey = 'backlog.guest'

export function guestGames(): Game[] {
  const saved = localStorage.getItem(guestKey)
  if (saved) return JSON.parse(saved).map(resolveStatus)
  return examples.map(([status, minutes, platform, favorite = false], index) => {
    const createdAt = Date.now() - index * 12 * 86400000
    return {
      ...newGame(catalog[index], platform),
      id: 'sample-' + catalog[index].appId,
      createdAt,
      activity: minutes ? {[monthKey(createdAt)]: {minutes, finished: status === 'Beaten'}} : undefined,
      status, minutes, favorite, statusMode: 'manual',
    }
  })
}

export function duration(minutes: number) {
  if (minutes < 60) return minutes + 'm'
  const hours = Math.floor(minutes / 60)
  return minutes % 60 ? hours + 'h ' + minutes % 60 + 'm' : hours + 'h'
}
