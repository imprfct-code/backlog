import { catalog, catalogId } from '../catalog.ts'
import type { CatalogGame, DiscoveryGame, Game, GameStats } from '../shared.ts'
import { releaseKey, tierKey, tierLibrary, type TierBoard } from '../tiers.ts'
import { upcoming } from '../upcoming.ts'
import { releaseDate, type Dismissal, type Wish } from '../wishlist.ts'
import { playStyle, type GameRole } from './playStyle.ts'

type Title = {
  title: string, cover: string, platform?: string | null, externalId?: string,
  appId?: number, genre?: string, tags?: string[], stats?: GameStats
}
export type PickMode = 'all' | GameRole | 'gems'
export type PickFilter = { mode: PickMode, anchor?: Game | Wish | null }
type Inputs = {
  games: Game[]
  board?: TierBoard
  tags?: Record<string, string[]>
  stats?: Record<string, GameStats>
  dismissed?: Dismissal[]
  reduced?: Dismissal[]
  wishlist: Wish[]
  hidden: number[]
  discovery: DiscoveryGame[]
  suggest?: boolean
  focus?: string
  filter?: PickFilter
}

type Feature = {name: string, weight: number}
type Example = Features & {title: string, value: number, dismissed: boolean, wish?: boolean}
type Link = {index: number, weight: number}
const returnPenalty = .25

const aliases = new Map([
  ['role-playing (rpg)', 'RPG'], ['role-playing', 'RPG'], ['simulator', 'Simulation'],
  ['platform', 'Platformer'], ['rogue-like', 'Roguelike'], ['first-person shooter', 'FPS'],
  ['turn-based strategy (tbs)', 'Turn-Based Strategy'], ['third-person', 'Third Person'],
  ['strategy/tactical', 'Strategy'], ['music/rhythm', 'Rhythm'], ['battle arena', 'MOBA'],
  ['sport', 'Sports'], ["hack and slash/beat 'em up", 'Hack and Slash'],
])
const ignored = new Set(['indie', 'singleplayer', 'early access', 'free to play', 'mature', 'nudity', 'sexual content', 'violent', 'gore'])
const broad = new Set([
  'action', 'adventure', 'action-adventure', 'casual', 'multiplayer', '2d', '3d', 'great soundtrack',
  'atmospheric', 'third person', 'first-person', 'story rich', 'beautiful', 'replay value', 'difficult',
  'real-time', 'side', 'scrolling',
])

function clamp(value: number, low = -2, high = 2) {
  return Math.max(low, Math.min(high, value))
}

function features(game: Title, labels: string[], stats?: GameStats) {
  const tags = new Map<string, Feature>()
  let squared = 0
  for (const label of [...labels, ...(game.genre?.split(/[,·]/) ?? [])]) {
    const clean = label.trim()
    const name = aliases.get(clean.toLowerCase()) ?? clean
    const tag = name.toLowerCase()
    if (!tag || ignored.has(tag) || tags.has(tag)) continue
    const weight = (broad.has(tag) ? .4 : 1) / (1 + tags.size / 6)
    tags.set(tag, {name, weight})
    squared += weight * weight
  }
  for (const item of tags.values()) item.weight /= Math.sqrt(squared)

  // Smooth the log odds of a positive review with 25 votes at the typical approval rate.
  const reviews = stats?.reviews ?? 0
  const positive = (stats?.positive ?? 0) * reviews / 100
  return {
    tags, coldStart: stats?.coldStart, appId: stats?.appId ?? catalogId(game), studio: stats?.studio?.toLowerCase(), neighbors: stats?.neighbors,
    quality: reviews ? clamp(Math.log((positive + 21) / (reviews - positive + 4)) - 1.65) : undefined,
    popularity: reviews ? clamp(Math.log10(reviews / 10000)) : undefined,
    igdb: stats?.igdb ? clamp((stats.igdb - 80) / 10) : undefined,
    acclaim: stats?.acclaim === undefined ? undefined : (stats.acclaim - 40) / 20,
  }
}

// Shrink each correlation towards zero when a profile is small or hardly varies.
function correlation(examples: Example[], field: 'quality' | 'popularity' | 'igdb' | 'acclaim') {
  let n = 0
  let x = 0, y = 0, xx = 0, yy = 0, xy = 0
  for (const item of examples) {
    const signal = item[field]
    if (signal === undefined) continue
    n++
    x += signal
    y += item.value
    xx += signal * signal
    yy += item.value * item.value
    xy += signal * item.value
  }
  if (n < 3) return 0
  return (xy - x * y / n) / Math.sqrt((xx - x * x / n + 4) * (yy - y * y / n + 1))
}

function calibrate(examples: Example[]) {
  const n = examples.length
  const mean = examples.reduce((sum, game) => sum + game.value, 0) / (n + 4)
  const generous = (examples.filter(game => game.value > .45).length - n / 2) / (n + 5)
  const trust = Math.min(1, (n + 1) / 10)
  const quality = clamp(.34 + .55 * correlation(examples, 'quality') + generous, .08, 1)
  const acclaim = clamp(.45 + .65 * correlation(examples, 'acclaim') - .55 * generous, .1, 1)
  const igdb = clamp(.13 + .3 * correlation(examples, 'igdb'), 0, .35)
  const popularity = clamp(-.04 + .7 * correlation(examples, 'popularity'), -.2, .5)

  function audience(item: Features) {
    const approval = Math.max(.05, quality + (item.acclaim === undefined ? .16 : -.12))
    return trust * (approval * (item.quality ?? 0) + acclaim * (item.acclaim ?? 0) +
      igdb * (item.igdb ?? 0) + popularity * (item.popularity ?? 0))
  }
  return {mean, trust, audience, tagWeight: Math.max(.2, .55 + 1.45 * generous)}
}

function tasteProfile({games, board, tags, stats, dismissed = [], focus}: Inputs, interests: Wish[], describe: (game: Title) => Features) {
  const ranked: string[] = []
  const hidden = new Set(board?.hidden)
  const rated = new Map<string, Title>()
  const examples: Example[] = []
  const dislikes: Example[] = []
  function learn(game: Title, value: number, dismissed = false) {
    const key = tierKey(game.title)
    if (hidden.has(key) || rated.has(key)) return
    rated.set(key, game)
    const item = features(game, tags?.[game.title] ?? [], stats?.[game.title])
    if (!item.tags.size && !item.neighbors?.length) return
    const target = dismissed ? dislikes : examples
    target.push({...item, title: game.title, value, dismissed})
  }
  if (board?.rows.some(row => row.ids.length)) {
    const {rows, library} = tierLibrary(games, board)
    rows.forEach((row, i) => {
      const cards = row.ids.map(id => library.get(id)).filter(card => !!card)
      cards.forEach((card, j) => {
        ranked.push(card.title)
        const position = i + .6 * j / cards.length
        const value = rows.length === 1 ? 1 - position : 1 - 2 * position / (rows.length - .4)
        learn({...card, genre: card.copies.find(copy => copy.genre)?.genre}, value)
      })
    })
  }
  for (const game of games) {
    if (game.hidden || game.id.startsWith('sample-')) continue
    if (game.review) learn(game, (game.review.rating - 3) * .4)
    else if (game.favorite) learn(game, .75)
  }
  const weights = calibrate(examples)
  const sources = examples.filter(item => item.value > 0).slice(0, 192).map(item => item.title)
  const selected = focus ? examples.find(item => item.title === focus && item.value > 0) : undefined
  for (const game of dismissed.slice(0, 50)) learn(game, -.65, true)

  const byTag = new Map<string, Link[]>()
  const byStudio = new Map<string, Link[]>()
  const similar = new Map<number, Link[]>()
  const nextGames = new Map<number, Link[]>()
  function add<K>(groups: Map<K, Link[]>, key: K, index: number, weight: number) {
    const group = groups.get(key)
    if (group) group.push({index, weight})
    else groups.set(key, [{index, weight}])
  }
  // Bound the work per candidate on large boards while retaining both ends of the order.
  const active = selected ? [{...selected, value: 1}, ...examples.filter(item => item.value <= 0)] : examples
  const sample = active.length <= 192 ? active :
    Array.from({length: 192}, (_, i) => active[Math.round(i * (active.length - 1) / 191)])
  // When a player likes most of their games, predict what they will play next.
  // For more selective players, favor similarity to their favorites.
  const nextWeight = clamp(2 * weights.mean, 0, 1)
  const training = [...sample, ...dislikes]
  // A wish signals interest but says nothing about how the player rates games.
  if (!selected) {
    for (const wish of interests.slice(0, 32)) {
      if (rated.has(tierKey(wish.title))) continue
      const item = describe(wish)
      if (item.neighbors?.length || [...item.tags.keys()].some(tag => !broad.has(tag))) {
        training.push({...item, title: wish.title, value: .15, dismissed: false, wish: true})
      }
    }
  }
  for (const [index, source] of training.entries()) {
    for (const [tag, feature] of source.tags) add(byTag, tag, index, feature.weight)
    if (source.studio) add(byStudio, source.studio, index, .28)
    for (const [id, next, similarity] of source.neighbors ?? []) {
      const weight = nextWeight * next + (1 - nextWeight) * similarity
      if (weight) add(nextGames, id, index, weight / 1000)
      if (similarity) add(similar, id, index, similarity / 1000)
    }
  }
  return {
    ranked, rated, sources, selected: selected?.title ?? '',
    byTag, byStudio, similar, nextGames, weights, training, size: sample.length,
    hasWishes: training.length > sample.length + dislikes.length,
  }
}

type Features = ReturnType<typeof features>

function explanation(source: Example, item: Features, audience: boolean) {
  if (source.wish) return 'Similar to ' + source.title + ' on your wishlist'
  if (audience) return 'Players who liked ' + source.title + ' also liked this'
  const shared = [...source.tags].flatMap(([tag, feature]) => {
    const other = item.tags.get(tag)
    return other ? [{name: other.name, strength: feature.weight * other.weight}] : []
  }).sort((a, b) => b.strength - a.strength).slice(0, 2)
  if (source.studio && source.studio === item.studio && shared.every(tag => broad.has(tag.name.toLowerCase()))) {
    return 'From the makers of ' + source.title
  }
  const tags = shared.map(tag => tag.name).join(' and ')
  return 'Like ' + source.title + (tags ? ' (' + tags + ')' : '')
}

function predict(item: Features, profile: ReturnType<typeof tasteProfile>, discovery: boolean, title: string) {
  const {weights, byTag, byStudio} = profile
  const related = discovery ? profile.nextGames : profile.similar
  const similarities = new Float64Array(profile.training.length)
  for (const [tag, feature] of item.tags) {
    for (const {index, weight} of byTag.get(tag) ?? []) {
      similarities[index] += feature.weight * weight
    }
  }
  if (item.studio) {
    for (const {index, weight} of byStudio.get(item.studio) ?? []) {
      similarities[index] += weight
    }
  }

  let best: Example | undefined
  let closest = 0, avoid = 0, preference = 0
  for (let i = 0; i < similarities.length; i++) {
    const similarity = similarities[i]
    if (!similarity) continue
    const source = profile.training[i]
    if (source.wish) {
      if (source.title === title || (item.appId && source.appId === item.appId)) continue
      const strength = similarity * .3
      if (strength > closest) {
        closest = strength
        best = source
      }
      continue
    }
    preference += similarity * (source.dismissed ? source.value : source.value - weights.mean)
    if (source.value > 0) {
      const strength = similarity * (.5 + .5 * source.value)
      if (strength > closest) {
        closest = strength
        best = source
      }
    } else avoid = Math.max(avoid, -similarity * source.value)
  }
  let liked = 0, disliked = 0, strongest = closest
  for (const {index, weight} of related.get(item.appId ?? 0) ?? []) {
    const source = profile.training[index]
    if (source.wish && (source.title === title || source.appId === item.appId)) continue
    if (source.value <= 0) {
      disliked -= weight * source.value
      continue
    }
    liked += weight * source.value
    const strength = clamp(weight * 4, .09, .58) * (.5 + .5 * source.value)
    if (strength > strongest) {
      best = source
      strongest = strength
    }
  }

  const audience = weights.audience(item)
  const taste = weights.tagWeight * preference / Math.sqrt(profile.size + 1) + .27 * (closest - avoid)
  const affinity = Math.log1p(25 * liked) - .6 * Math.log1p(25 * disliked)
  const score = audience + taste + .18 * affinity - .15 * Math.log1p(25 * disliked)
  // A library sort can use the player's rating preferences alone. Discovery needs a reason.
  const minimum = profile.selected ? .28 : best?.wish ? .12 : .04
  if (!best || strongest < minimum) {
    if (item.quality !== undefined || item.acclaim !== undefined || item.igdb !== undefined) return {score, match: undefined}
    return
  }
  const popularity = weights.trust * (item.popularity ?? 0)
  // New games have no co-like links yet. Give content similarity more weight for them.
  const similarity = item.coldStart && related.size ? 1.2 : .75
  const relevance = profile.selected
    ? closest * (1.5 + 3 * affinity) + .2 * audience + .45 * taste - .5 * avoid
    : .45 * audience + .12 * weights.trust * (item.quality ?? 0) + .15 * popularity +
      .65 * taste + (best.wish ? 3 : similarity) * closest + affinity + .4 * (best.value - avoid)
  const reason = explanation(best, item, strongest > closest)
  return {score, match: {score, relevance, reason, source: best.title, strength: strongest}}
}

function overlap(a: Features, b: Features) {
  let total = 0
  for (const [tag, item] of a.tags) total += item.weight * (b.tags.get(tag)?.weight ?? 0)
  return total
}

function discover<T extends CatalogGame>(
  games: T[], known: (game: Title) => boolean,
  score: (game: T) => {source: string, relevance: number} | undefined, describe: (game: Title) => Features,
) {
  const seen = new Set<string>()
  const ids = new Set<number>()
  const candidates = []
  for (const game of games) {
    const key = releaseKey(game.title)
    if (seen.has(key) || ids.has(game.appId) || known(game)) continue
    seen.add(key)
    ids.add(game.appId)
    const result = score(game)
    if (result) candidates.push({game, source: result.source, relevance: result.relevance, penalty: 0})
  }
  // Greedily balance relevance with distance from the games already shown.
  const pool = candidates.sort((a, b) => b.relevance - a.relevance).slice(0, 120)
    .map(item => ({...item, features: describe(item.game)}))
  const picks: T[] = []
  while (pool.length && picks.length < 30) {
    const best = pool.reduce((a, b) => a.relevance - a.penalty >= b.relevance - b.penalty ? a : b)
    pool.splice(pool.indexOf(best), 1)
    picks.push(best.game)
    for (const item of pool) {
      const similarity = overlap(best.features, item.features)
      const sameSource = best.source === item.source
      const studio = best.features.studio
      const sameStudio = studio && studio === item.features.studio
      item.penalty = Math.max(item.penalty, .55 * similarity + (sameSource ? .56 : 0) + (sameStudio ? .5 : 0))
    }
  }
  return picks
}

function contains(games: Title[], excluded: number[] = [], hidden: string[] = [], stats?: Inputs['stats']) {
  if (!games.length && !excluded.length && !hidden.length) return () => false
  const keys = new Set(hidden)
  const ids = new Set(excluded)
  for (const game of games) {
    keys.add(releaseKey(game.title))
    const id = catalogId(game) ?? stats?.[game.title]?.appId
    if (id) ids.add(id)
  }
  return (game: Title) => keys.has(releaseKey(game.title)) || ids.has(catalogId(game) ?? stats?.[game.title]?.appId ?? 0)
}

function playingGames(games: Game[]) {
  const active = games.filter(game => game.status === 'Playing' && !game.hidden && !game.id.startsWith('sample-'))
    .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
  const seen = new Set<string>()
  return active.filter(game => {
    const key = releaseKey(game.title)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function candidates({wishlist, games, board, dismissed = [], hidden, stats}: Inputs) {
  if (!wishlist.length) return []
  const blocked = contains([...games, ...(board?.custom ?? []), ...dismissed], hidden, board?.hidden, stats)
  const seen = new Set<string>()
  return wishlist.filter(game => {
    const key = releaseKey(game.title)
    if (blocked(game) || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function recommendations(input: Inputs) {
  const {games, board, wishlist, hidden, tags, stats, discovery, dismissed = [], reduced = [], suggest = true} = input
  const extra = new Map(discovery.map(game => [tierKey(game.title), game]))
  function describe(game: Title) {
    const entry = extra.size && !game.tags ? extra.get(tierKey(game.title)) : undefined
    const labels = game.tags ?? tags?.[game.title] ?? entry?.tags ?? []
    return features(game, labels, game.stats ?? stats?.[game.title] ?? entry?.stats)
  }
  const isDismissed = contains(dismissed, [], [], stats)
  const lowerPriority = contains(reduced, [], [], stats)
  const eligible = candidates(input)
  const profile = tasteProfile(input, eligible.filter(game => !lowerPriority(game)), describe)
  const {ranked, sources, selected} = profile
  const personalized = profile.size > 0 || profile.hasWishes
  const owned = personalized ? games : games.filter(game => !game.id.startsWith('sample-') || profile.rated.has(tierKey(game.title)))
  const known = contains([...owned, ...wishlist, ...(board?.custom ?? []), ...dismissed], hidden, board?.hidden, stats)
  const rated = contains([...profile.rated.values(), ...dismissed], [], board?.hidden, stats)
  const cache = new WeakMap<Title, ReturnType<typeof predict>>()
  function estimate(game: Title) {
    if (!personalized) return
    if (cache.has(game)) return cache.get(game)
    const discoveryPick = suggest && !selected && !known(game)
    const result = rated(game) ? undefined : predict(describe(game), profile, discoveryPick, game.title)
    if (result && reduced.length && lowerPriority(game)) {
      result.score -= returnPenalty
      if (result.match) {
        result.match.score = result.score
        result.match.relevance -= returnPenalty
      }
    }
    cache.set(game, result)
    return result
  }
  function canRank(game: Title) {
    return !!estimate(game)
  }
  function match(game: Title) {
    return estimate(game)?.match
  }
  function byRecommendation(a: Title, b: Title) {
    const left = estimate(a)
    const right = estimate(b)
    if (left && right) return right.score - left.score
    if (left || right) return Number(!!right) - Number(!!left)
    return Number(isDismissed(a)) - Number(isDismissed(b)) || Number(lowerPriority(a)) - Number(lowerPriority(b))
  }

  const playing = playingGames(games)
  const mode = input.filter?.mode ?? 'all'
  const anchor = mode === 'side' && input.filter?.anchor === undefined ? playing[0] : input.filter?.anchor
  function roleFit(role: GameRole, main?: Title | null) {
    const reference = main && describe(main)
    const same = main && contains([main], [], [], stats)
    return (game: Title) => {
      if (same?.(game)) return
      const item = describe(game)
      const fit = playStyle(item.tags.keys(), role)
      if (!fit) return
      const similarity = reference ? overlap(item, reference) : 0
      return {score: fit.score - 2 * similarity, reason: fit.reason}
    }
  }
  function forRole<T extends Game | Wish>(games: T[], role: GameRole, main?: Game | Wish | null) {
    const fit = roleFit(role, main)
    return games.flatMap(game => {
      if (dismissed.length && isDismissed(game)) return []
      const style = fit(game)
      if (!style) return []
      const score = estimate(game)?.score ?? (lowerPriority(game) ? -returnPenalty : 0)
      return [{game, reason: style.reason, score: score + style.score}]
    }).sort((a, b) => b.score - a.score)
  }
  const fit = mode === 'main' || mode === 'side' ? roleFit(mode, anchor) : undefined
  function rank(game: CatalogGame) {
    const result = match(game)
    if (selected && !result) return
    const style = fit?.(game)
    if (fit && !style) return
    if (!result && mode === 'all') return
    const prior = result ? result.relevance : .35 * (describe(game).quality ?? 0) - (lowerPriority(game) ? returnPenalty : 0)
    return {source: result?.source ?? game.title, relevance: prior + (style?.score ?? 0)}
  }
  const released = suggest ? discovery.filter(game => !game.release) : []
  const pool = mode === 'gems'
    ? released.filter(({stats}) => (stats?.positive ?? 0) >= 90 && (stats?.reviews ?? Infinity) < 20_000)
    : [...catalog, ...released]
  const picks = suggest && (mode !== 'all' || sources.length || profile.hasWishes)
    ? discover(pool, known, rank, describe) : []
  const featured = picks.length > 6 ? picks.slice(6, 18) : picks
  const announced = suggest ? discovery.filter(game => game.release && releaseDate(game.release)) : []
  const coming = suggest ? [...announced, ...upcoming.filter(game => releaseDate(game.release))
    .map(game => ({...game, hours: null, tags: tags?.[game.title] ?? []}))] : []
  const isUpcoming = contains(coming, [], [], stats)
  const saved = suggest && mode !== 'gems'
    ? eligible.filter(game => !isUpcoming(game) && !releaseDate(game.release) && (!selected || match(game))) : []
  const savedPicks = mode === 'main' || mode === 'side'
    ? forRole(saved, mode, anchor).map(item => item.game) : saved.sort(byRecommendation)

  const watch = mode !== 'gems' ? discover(coming, known, game => {
    const style = fit?.(game)
    if (fit && !style) return
    const result = match(game)
    if (result && result.strength >= .18) return {source: result.source, relevance: result.relevance + (style?.score ?? 0)}
    if (!personalized) return {source: game.title, relevance: (style?.score ?? 0) - (lowerPriority(game) ? 1 : 0)}
  }, describe) : []

  return {
    ranked, sources, selected, personalized, known, dismissed, reduced, isDismissed, lowerPriority, isUpcoming,
    canRank, match, byRecommendation, picks, savedPicks, featured, watch, playing, forRole, mode, anchor, fit,
  }
}
