import { resolveStatus } from '../shared'
import { catalog } from '../catalog'
import type { CatalogGame, Game, GameInput, Platform, Status } from '../shared'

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
  ['Paused', 1080], ['Completed', 3852, 'PSN', true], ['Backlog', 0, 'PSN'],
  ['Backlog', 0, 'PSN'], ['Completed', 712], ['Playing', 1764, 'Steam', true],
  ['Paused', 834, 'PSN'], ['Completed', 946, 'PSN'], ['Backlog', 0], ['Backlog', 0],
  ['Completed', 142, 'PSN'], ['Backlog', 0], ['Completed', 198], ['Dropped', 54],
  ['Backlog', 0], ['Backlog', 0, 'PSN'], ['Backlog', 0], ['Completed', 1610, 'PSN'],
  ['Backlog', 0, 'PSN'], ['Paused', 420], ['Backlog', 0],
]

export const guestKey = 'backlog.guest'

export function guestGames(): Game[] {
  const saved = localStorage.getItem(guestKey)
  if (saved) return JSON.parse(saved).map(resolveStatus)
  return examples.map(([status, minutes, platform, favorite = false], index) => ({
    ...newGame(catalog[index], platform),
    id: 'sample-' + catalog[index].appId,
    createdAt: Date.now() - index * 86400000,
    status, minutes, favorite, statusMode: 'manual',
  }))
}

export function duration(minutes: number) {
  if (minutes < 60) return minutes + 'm'
  const hours = Math.floor(minutes / 60)
  return minutes % 60 ? hours + 'h ' + minutes % 60 + 'm' : hours + 'h'
}

export function timeLeft(game: Game) {
  if (!game.hours) return null
  const minutes = Math.round(game.hours * 60) - game.minutes
  return minutes > 0 ? minutes : null
}
