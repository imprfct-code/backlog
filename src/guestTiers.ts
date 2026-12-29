import { withoutGames } from '../shared'
import type { TierBoard } from '../tiers'

export const guestKey = 'backlog.guest.tiers'

export function guestBoard(): TierBoard {
  const saved = JSON.parse(localStorage.getItem(guestKey) ?? '[]')
  if (Array.isArray(saved)) return {rows: saved, custom: [], hidden: []}
  if (!Array.isArray(saved.rows)) throw new Error('Invalid tier list')
  return {rows: saved.rows, custom: saved.custom ?? [], hidden: saved.hidden ?? []}
}

export function clearGuestRankings(ids: Set<string>) {
  const board = guestBoard()
  localStorage.setItem(guestKey, JSON.stringify({...board, rows: withoutGames(board.rows, ids)}))
}
