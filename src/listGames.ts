import type { GameList, ListRules } from '../lists'
import type { Game, GameTimes } from '../shared'
import { matchesTitle, timeLeft } from './games'

export type ListLibrary = {
  games: Game[]
  byId: Map<string, Game>
  times: Record<string, GameTimes> | null | undefined
  tags: Record<string, string[]> | undefined
}

export type ListView = {
  list: GameList
  games: Game[]
  beaten: number
  finite: number
}

function tagKey(text: string) {
  const key = text.toLowerCase().replace(/[-\s]+/g, '')
  if (key === 'firstpersonshooter') return 'fps'
  if (key === 'roleplaying' || key === 'roleplayinggame') return 'rpg'
  return key
}

export function tagOptions({games, tags}: Pick<ListLibrary, 'games' | 'tags'>) {
  const labels = new Set<string>()
  for (const game of games) {
    if (game.genre) labels.add(game.genre)
    for (const tag of tags?.[game.title] ?? []) labels.add(tag)
  }
  return [...labels].sort((a, b) => a.localeCompare(b))
}

export function matchesTag(tag: string, tags: ListLibrary['tags']) {
  const key = tagKey(tag)
  const matches = (label: string) => tagKey(label) === key
  return (game: Game) => matches(game.genre) || (key === 'rpg' && /\bRPG\b/i.test(game.genre)) ||
    (/[,/]/.test(game.genre) && game.genre.split(/[,/]+/).some(matches)) || !!tags?.[game.title]?.some(matches)
}

export function listDataNotice(rules: ListRules | undefined, library: ListLibrary) {
  if (!rules?.tag && !rules?.hoursLeft) return
  if (library.times === undefined) return 'Loading game data…'
  if (rules.tag && !library.tags) return 'Catalog tags are unavailable. Using saved genres only.'
  if (rules.hoursLeft && !library.times) return 'Game times are unavailable. Using saved estimates only.'
}

function cleanTitle(title: string) {
  return title.replace(/[™®]/g, '').replace(/’/g, "'")
}

export function seriesOptions(games: Game[]) {
  const titles = [...new Set(games.map(game => cleanTitle(game.title)))]
    .sort((a, b) => a.localeCompare(b))
  const series = new Set<string>()
  let previous: string[] = []
  for (const title of titles) {
    const words = title.split(/[\s:–—]+/)
    let shared = 0
    while (shared < words.length && words[shared].toLowerCase() === previous[shared]?.toLowerCase()) shared++
    const prefix = words.slice(0, shared).join(' ').replace(/[-\s]+$/, '')
    if (prefix.length >= 3 && !/^(the|new|super|star|final)$/i.test(prefix)) series.add(prefix)
    previous = words
  }
  return [...series]
}

export function initials(title: string) {
  return title.split(/\s+/).map(word => word[0]).join('').toLowerCase()
}

export function seriesByInitials(games: Game[], key: string) {
  const matches = new Map<string, string>()
  if (/^\p{L}{2,5}$/u.test(key)) {
    for (const game of games) {
      const prefix = cleanTitle(game.title).split(/[\s:–—]+/, key.length).join(' ')
      if (initials(prefix) === key) matches.set(prefix.toLowerCase(), prefix)
    }
  }
  return [...matches.values()]
}

function ruleMatcher(rules: ListRules, {times, tags}: ListLibrary) {
  const tests: ((game: Game) => boolean)[] = []
  const {title, tag, platform, status, favorites, hoursLeft, achievements} = rules
  if (title) tests.push(game => matchesTitle(game.title, title))
  if (tag) tests.push(matchesTag(tag, tags))
  if (platform) tests.push(game => game.platform === platform)
  if (status) tests.push(game => game.status === status)
  if (favorites) tests.push(game => game.favorite)
  if (hoursLeft) tests.push(game => (timeLeft(game, times?.[game.title]) ?? Infinity) <= hoursLeft * 60)
  if (achievements) tests.push(game => !!game.total && (game.earned ?? 0) * 100 >= achievements * game.total)
  return (game: Game) => tests.length > 0 && (rules.any ? tests.some(test => test(game)) : tests.every(test => test(game)))
}

export function listGames(list: GameList, library: ListLibrary) {
  if (!list.rules) return list.ids.map(id => library.byId.get(id)).filter(game => game !== undefined)
  const matches = ruleMatcher(list.rules, library)
  const included = new Set(list.ids)
  const excluded = new Set(list.excluded)
  return library.games.filter(game => included.has(game.id) || (!excluded.has(game.id) && matches(game)))
}

export function listView(list: GameList, library: ListLibrary): ListView {
  const games = listGames(list, library)
  const beaten = games.filter(game => game.status === 'Beaten').length
  const finite = games.filter(game => game.status !== 'Continuous').length
  return {list, games, beaten, finite}
}

export function setMembership(list: GameList, games: Game[], add: boolean, library: ListLibrary): GameList {
  const matches = list.rules && ruleMatcher(list.rules, library)
  const included = new Set(list.ids)
  const excluded = new Set(list.excluded)
  for (const game of games) {
    const automatic = matches?.(game)
    if (add && !automatic) included.add(game.id)
    else included.delete(game.id)
    if (!add && automatic) excluded.add(game.id)
    else excluded.delete(game.id)
  }
  return {...list, ids: [...included], excluded: [...excluded]}
}
