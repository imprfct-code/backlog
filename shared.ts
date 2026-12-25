export type User = {
  id: string
  name: string
  username: string
  email: string
  avatar?: string | null
}

export const usernamePattern = /^[a-z0-9_-]{3,30}$/

export const platforms = ['Steam', 'PSN', 'Nintendo', 'Xbox', 'Epic Games', 'Other'] as const
export type Platform = typeof platforms[number]
export const statuses = ['Backlog', 'Playing', 'Continuous', 'Paused', 'Beaten', 'Dropped'] as const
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
  detached?: boolean
  hidden?: boolean
  createdAt: number
}

export type GameChanges = Partial<GameInput> & {addMinutes?: number}

export function applyGameChanges(game: Game, {addMinutes, ...changes}: GameChanges) {
  if (addMinutes) return resolveStatus({...game, ...changes, minutes: game.minutes + addMinutes, lastPlayed: Date.now()})
  return resolveStatus({...game, ...changes})
}

export type PlayPlan = {
  start: string
  deadline: string
  budget: number
  goal: 'main' | 'extra' | 'complete'
  strategy: 'balanced' | 'quantity' | 'longest'
  parallel: 1 | 2 | 3
  remaining: boolean
  includeStarted: boolean
  steps: { id: string, minutes: number }[]
}

export function prunePlan(plan: PlayPlan | null, games: Game[], includeHidden = false): PlayPlan | null {
  if (!plan) return null
  const eligible = new Set(games.filter(game => (includeHidden || !game.hidden) && game.status !== 'Continuous').map(game => game.id))
  const steps = plan.steps.filter(step => eligible.has(step.id))
  if (!steps.length) return null
  return steps.length === plan.steps.length ? plan : { ...plan, steps }
}

export type TierRow = {
  label: string
  ids: string[]
}

export function withoutGames(rows: TierRow[], removed: Set<string>) {
  return rows.map(row => ({ ...row, ids: row.ids.filter(id => !removed.has(id)) }))
}

export function automaticStatus(game: Pick<Game, 'minutes' | 'lastPlayed' | 'earned' | 'total'>): Status {
  if (game.total && game.earned === game.total) return 'Beaten'
  if (game.lastPlayed && Date.now() - game.lastPlayed <= 30 * 86_400_000) return 'Playing'
  if (game.minutes || game.earned || game.lastPlayed) return 'Paused'
  return 'Backlog'
}

type StoredGame = Omit<Game, 'status'> & { status: Status | 'Completed' | '100%' }

export function resolveStatus(game: StoredGame): Game {
  // Older imports had no override flag. Keep explicit choices outside the default backlog.
  const legacyAuto = game.externalId && game.status === 'Backlog'
  const statusMode = game.statusMode ?? (legacyAuto ? 'auto' : 'manual')
  const status = game.status === 'Completed' || game.status === '100%' ? 'Beaten' : game.status
  return { ...game, statusMode, status: statusMode === 'auto' ? automaticStatus(game) : status }
}
