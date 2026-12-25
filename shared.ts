export type User = {
  id: string
  name: string
  email: string
}

export const platforms = ['Steam', 'PSN', 'Nintendo', 'Xbox', 'Epic Games', 'Other'] as const
export type Platform = typeof platforms[number]
export const statuses = ['Backlog', 'Playing', 'Paused', 'Completed', '100%', 'Dropped'] as const
export type Status = typeof statuses[number]

export type GameTimes = {
  id: number
  main: number | null
  extra: number | null
  complete: number | null
}

export type CatalogGame = {
  appId: number
  title: string
  hours: number
  genre: string
  cover: string
}

type Progress = {
  earned?: number
  total?: number
  lastPlayed?: number
  psnPlatform?: string
  psnPlayId?: string
}

export type ImportedGame = Progress & {
  externalId: string
  title: string
  cover: string
  minutes: number
}

export type Review = {
  text: string
  rating: number
  isPublic: boolean
  updatedAt?: number
}

export type FeedReview = {
  title: string
  cover: string
  platform: Platform
  author: string
  text: string
  rating: number
  updatedAt: number
}

export type GameInput = {
  title: string
  cover: string
  platform: Platform
  status: Status
  statusMode?: 'auto' | 'manual'
  minutes: number
  hours: number | null
  genre: string
  notes: string
  review?: Review | null
  favorite: boolean
}

export type Game = GameInput & Progress & {
  id: string
  externalId?: string
  createdAt: number
}

export type TierRow = {
  label: string
  ids: string[]
}

export function withoutGames(rows: TierRow[], removed: Set<string>) {
  return rows.map(row => ({ ...row, ids: row.ids.filter(id => !removed.has(id)) }))
}

export function automaticStatus(game: Pick<Game, 'minutes' | 'lastPlayed' | 'earned' | 'total'>): Status {
  if (game.total && game.earned === game.total) return '100%'
  if (game.lastPlayed && Date.now() - game.lastPlayed <= 30 * 86_400_000) return 'Playing'
  if (game.minutes || game.earned || game.lastPlayed) return 'Paused'
  return 'Backlog'
}

export function resolveStatus(game: Game): Game {
  // Older imports had no override flag. Keep explicit choices outside the default backlog.
  const legacyAuto = game.externalId && game.status === 'Backlog'
  const statusMode = game.statusMode ?? (legacyAuto ? 'auto' : 'manual')
  return { ...game, statusMode, status: statusMode === 'auto' ? automaticStatus(game) : game.status }
}
