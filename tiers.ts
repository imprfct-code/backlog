import type { Game, TierRow } from './shared.ts'

export type CustomGame = { id: string, title: string, cover: string }
export type TierBoard = { rows: TierRow[], custom: CustomGame[], hidden: string[] }
export const customGameLimit = 500

export function tierKey(title: string) {
  const name = title.toLowerCase().replace(/[®™]/g, '').trim()
  const base = name
    .replace(/\s*(?:for )?\(?ps[45](?:\s*(?:&|and|\/)\s*ps[45])?\)?$/u, '')
    .replace(/\b(?:(?:digital )?(?:standard|deluxe|ultimate|definitive|complete|game of the year|goty) edition|director['’]?s cut)$/u, '')
  return base.normalize('NFD').replace(/[^\p{L}\p{N}+#]/gu, '') || name || title
}

// Avoid suggesting a different release of a game without merging its library or tier entries.
export function releaseKey(title: string) {
  return tierKey(title.replace(/[®™]/g, '').trim()
    .replace(/\s*\(\d{4}(?: edition)?\)$/i, '')
    .replace(/\s+(?:(?:special|legendary|anniversary|enhanced) edition|remastered|enhanced|the complete edition)$/i, ''))
}

type Entry = { id: string, title: string, hidden?: boolean | number }

export function uniqueRows(rows: TierRow[], entries: Entry[], hidden: string[]) {
  const byId = new Map(entries.map(game => [game.id, game]))
  const excluded = new Set(hidden)
  const ranked = new Set<string>()
  return rows.map(row => ({
    ...row,
    ids: row.ids.filter(id => {
      const game = byId.get(id)
      if (!game) return false
      const key = tierKey(game.title)
      if (excluded.has(key)) return false
      // A library hide keeps its rank for restoration without claiming the visible copy's slot.
      if (game.hidden) return true
      if (ranked.has(key)) return false
      ranked.add(key)
      return true
    }),
  }))
}

export type TierGame = CustomGame & { key: string, platform: string | null, copies: Game[], custom?: CustomGame, hidden: boolean }

export function tierLibrary(games: Game[], board: TierBoard) {
  const entries: (Game | CustomGame)[] = [...board.custom, ...games]
  const rows = uniqueRows(board.rows, entries, board.hidden)
  const hidden = new Set(board.hidden)
  const ranked = new Set(rows.flatMap(row => row.ids))
  const groups = new Map<string, TierGame>()
  for (const game of entries) {
    if ('hidden' in game && game.hidden) continue
    const key = tierKey(game.title)
    const {id, title, cover} = game
    const card: TierGame = groups.get(key) ?? {id, key, title, cover, platform: null, copies: [], hidden: hidden.has(key)}
    if ('platform' in game) card.copies.push(game)
    else card.custom = game
    if (ranked.has(id)) {
      card.id = id
      card.title = title
    }
    if (!card.cover || ('platform' in game && game.platform === 'Steam' && cover)) card.cover = cover
    groups.set(key, card)
  }
  const library = new Map<string, TierGame>()
  let hiddenCount = 0
  for (const card of groups.values()) {
    if (card.hidden) hiddenCount++
    card.platform = [...new Set(card.copies.map(game => game.platform))].join(', ') || null
    library.set(card.id, card)
  }
  return { rows, library, groups, hiddenCount }
}
