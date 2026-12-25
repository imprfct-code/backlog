export type User = {
  id: string
  name: string
  email: string
}

export const platforms = ['Steam', 'PSN', 'Nintendo', 'Xbox', 'Epic Games', 'Other'] as const
export type Platform = typeof platforms[number]
export const statuses = ['Backlog', 'Playing', 'Paused', 'Completed', '100%', 'Dropped'] as const
export type Status = typeof statuses[number]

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
