import { setFinish, trackEdit, type Finish, type Month } from './activity.ts'

export type User = {
  id: string
  name: string
  username: string
  email: string
  avatar?: string | null
}

export const usernamePattern = /^[a-z0-9_-]{3,30}$/

export const sources = ['Steam', 'PSN'] as const
export type Source = typeof sources[number]
export const syncIntervalHours = 6
export type SyncStatus = Partial<Record<Source, { syncedAt: number | null, failed: boolean }>>

export const platforms = [...sources, 'Nintendo', 'Xbox', 'Epic Games', 'Other'] as const
export type Platform = typeof platforms[number]
export const statuses = ['Backlog', 'Playing', 'Continuous', 'Paused', 'Beaten', 'Dropped'] as const
export type Status = typeof statuses[number]

export type GameTimes = {
  id: number
  main: number | null
  extra: number | null
  complete: number | null
}

export type GameStats = {
  reviews?: number
  positive?: number
  appId?: number
  igdb?: number
  acclaim?: number
  studio?: string
  coldStart?: boolean
  neighbors?: [appId: number, next: number, similarity: number][]
}

export type GameInfo = {
  cover?: string
  tags?: string[]
  stats?: GameStats
  description?: string
  release?: string
  developer?: string
  publisher?: string
  genre?: string
  store?: string
  screenshots: string[]
  previews?: Record<string, string>
  times?: GameTimes
}

export type CatalogGame = {
  appId: number
  title: string
  hours: number | null
  genre: string
  cover: string
}

export type DiscoveryGame = CatalogGame & { tags: string[], stats?: GameStats, release?: string }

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
  id: string
  likes: number
  comments: number
  liked: boolean
  mine: boolean
  signedIn: boolean
  title: string
  cover: string
  platform: Platform
  author: string
  username: string
  text: string
  rating: number
  updatedAt: number
}

export type ReviewComment = {
  id: number
  author: string
  username: string
  text: string
  createdAt: number
  canDelete: boolean
}

export type ReviewThread = {review: FeedReview, comments: ReviewComment[]}

export type InboxItem = {
  id: number
  title: string
  createdAt: number
  seen: boolean
  body: string | null
} & (
  | {kind: 'like' | 'comment', actor: string, gameId: string}
  | {kind: 'sale' | 'release'}
)

export type Inbox = {items: InboxItem[], unread: number, more: boolean}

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
  activity?: Record<string, Month>
  externalId?: string
  detached?: boolean
  hidden?: boolean
  archived?: boolean
  kept?: boolean
  createdAt: number
}

export function changeGameVisibility(game: Game, hidden: boolean): Game {
  return {
    ...game,
    hidden: hidden || undefined,
    archived: hidden || undefined,
    kept: !hidden || game.kept,
  }
}

type PlayProgress = Progress & Pick<Game, 'minutes' | 'externalId'>
export type GameProgress = PlayProgress & Pick<Game, 'id' | 'activity'>

function updatedAchievements(item: PlayProgress, previous?: Game) {
  const earned = item.earned ?? previous?.earned
  const total = item.total ?? previous?.total
  if (total !== undefined && (earned ?? 0) > total) return
  if (previous?.earned === undefined && previous?.total === undefined) return { earned, total }

  if (item.lastPlayed && previous.lastPlayed) {
    if (item.lastPlayed < previous.lastPlayed) return
    if (item.lastPlayed > previous.lastPlayed && item.earned !== undefined && item.total) return { earned, total }
  }
  // Trophy-only exports have no play date. Only a newer, complete snapshot can lower a count.
  if ((earned ?? 0) < (previous.earned ?? 0) || (total ?? 0) < (previous.total ?? 0)) return
  return { earned, total }
}

export function mergedProgress(item: PlayProgress, previous?: Game) {
  return {
    minutes: Math.max(item.minutes, previous?.minutes ?? 0),
    ...updatedAchievements(item, previous),
    lastPlayed: Math.max(item.lastPlayed ?? 0, previous?.lastPlayed ?? 0) || undefined,
  }
}

export function applyProgress(game: Game, item: PlayProgress) {
  const next = resolveStatus({...game, ...mergedProgress(item, game)})
  if (!game.externalId && item.externalId) {
    return {...next, externalId: item.externalId, psnPlayId: item.psnPlayId, psnPlatform: item.psnPlatform, kept: true}
  }
  if (next.minutes === game.minutes && next.lastPlayed === game.lastPlayed && next.earned === game.earned &&
    next.total === game.total && next.status === game.status) return game
  return next
}

export type GameChanges = Partial<GameInput> & {addMinutes?: number, finish?: Finish}

export function applyGameChanges(game: Game, {addMinutes, finish, ...changes}: GameChanges) {
  const session = addMinutes ? {minutes: game.minutes + addMinutes, lastPlayed: Date.now()} : {}
  const next = trackEdit(resolveStatus({...game, ...changes, ...session}), game, addMinutes)
  return finish ? setFinish(next, finish) : next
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
