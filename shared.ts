export type User = {
  id: string
  name: string
  email: string
}

export const platforms = ['Steam', 'PSN', 'Nintendo', 'Xbox', 'Epic Games', 'Other'] as const
export type Platform = typeof platforms[number]
export const statuses = ['Backlog', 'Playing', 'Completed', 'Paused', 'Dropped'] as const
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
