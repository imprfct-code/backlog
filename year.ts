import { monthKey, type Month } from './activity.ts'
import type { Game } from './shared.ts'
import { tierKey } from './tiers.ts'

export type YearSettings = { goal: number | null, pick: string | null, shareId: string | null }
export const privateYear: YearSettings = {goal: null, pick: null, shareId: null}
export type YearGame = Pick<Game, 'title' | 'cover' | 'platform'> & { months: Record<number, Month> }
export type SharedYear = Omit<YearSettings, 'shareId'> & {
  year: number
  username: string
  published: boolean
  games: YearGame[]
}

export function gameOfYear(games: YearGame[], pick: string | null) {
  if (!pick) return
  const key = tierKey(pick)
  return games.find(game => tierKey(game.title) === key)
}

export function yearGames(library: Iterable<Game>, year: number) {
  const now = Date.now()
  if (year > new Date(now).getUTCFullYear()) return []
  const selected = new Map<string, YearGame>()
  const prefix = year + '-'
  for (const game of library) {
    if (game.hidden || game.archived) continue
    const months = {...game.activity}
    if (game.lastPlayed && game.lastPlayed <= now) {
      const last = monthKey(game.lastPlayed)
      months[last] ??= {played: true}
    }
    let card: YearGame | undefined
    for (const [date, entry] of Object.entries(months)) {
      if (!date.startsWith(prefix)) continue
      if (!card) {
        const {title, cover, platform} = game
        const key = tierKey(title)
        card = selected.get(key) ?? {title, cover, platform, months: {}}
        selected.set(key, card)
        if (!card.cover || (platform === 'Steam' && cover)) {
          card.cover = cover
          card.platform = platform
        }
      }
      const month = Number(date.slice(5))
      const total = card.months[month] ??= {}
      if (entry.finished) total.finished = true
      if (entry.minutes) total.minutes = (total.minutes ?? 0) + entry.minutes
      if (entry.earned) total.earned = (total.earned ?? 0) + entry.earned
    }
  }
  return [...selected.values()]
}
