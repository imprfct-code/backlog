import { withoutGames } from '../shared'
import type { TierBoard } from '../tiers'

export const guestKey = 'backlog.guest.tiers'

export function guestBoard(): TierBoard {
  const saved = JSON.parse(localStorage.getItem(guestKey) ?? '[]')
  return Array.isArray(saved) ? { rows: saved, custom: [], hidden: [] } : saved
}

export function clearGuestRankings(ids: Set<string>) {
  const board = guestBoard()
  localStorage.setItem(guestKey, JSON.stringify({...board, rows: withoutGames(board.rows, ids)}))
}
