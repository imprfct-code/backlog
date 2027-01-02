import {
  exchangeAccessCodeForAuthTokens,
  exchangeNpssoForAccessCode,
  exchangeRefreshTokenForAuthTokens,
  getProfileFromAccountId,
  getProfileFromUserName,
  getUserPlayedGames,
  getUserTitles,
  type AuthTokensResponse,
} from 'psn-api'
import { z } from 'zod'
import type { Game, ImportedGame } from '../shared.ts'
import { psnLanguages } from '../stores.ts'
import { sameGame, type Wish } from '../wishlist.ts'

const id = z.string().regex(/^[\w-]{1,128}$/)
const name = z.string().trim().min(1).max(256)
const category = z.string().trim().max(80).nullish()
const count = z.int().min(0).max(10000).default(0)
const trophies = z.object({ bronze: count, silver: count, gold: count, platinum: count })
  .transform(({ bronze, silver, gold, platinum }) => bronze + silver + gold + platinum)
const cover = z.string().max(2048).nullish().transform(value => {
  if (!value || !URL.canParse(value)) return ''
  const url = new URL(value)
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return ''
  if (!/\.(playstation\.(com|net)|sonyentertainmentnetwork\.com)$/.test(url.hostname)) return ''
  url.protocol = 'https:'
  return url.href.length <= 2048 ? url.href : ''
})

const storeResults = z.object({
  data: z.object({ universalSearch: z.object({ results: z.array(z.unknown()) }) }),
})
const storeGame = z.object({
  __typename: z.enum(['Product', 'Concept']),
  id,
  name,
  storeDisplayClassification: z.enum(['FULL_GAME', 'GAME_BUNDLE', 'PREMIUM_EDITION']).optional(),
  price: z.object({
    basePrice: z.string(),
    discountedPrice: z.string(),
    discountText: z.string().nullish(),
    isFree: z.boolean(),
    isExclusive: z.boolean(),
    isTiedToSubscription: z.boolean(),
  }).optional().catch(undefined),
  skus: z.array(z.object({type: z.string()})).catch([]),
  media: z.array(z.object({ role: z.string(), type: z.string(), url: cover.catch('') })).nullish(),
})

export function storeCover(media: z.infer<typeof storeGame>['media']) {
  const images = media?.filter(image => image.type === 'IMAGE' && image.url)
  const art = images?.find(image => image.role === 'PORTRAIT_BANNER') ?? images?.find(image => image.role === 'MASTER')
  if (!art) return ''
  const url = new URL(art.url)
  if (url.hostname === 'image.api.playstation.com') url.searchParams.set('w', '480')
  return url.href.length <= 2048 ? url.href : art.url
}

export async function psnProducts(searchTerm: string, country = 'US') {
  const languageCode = psnLanguages[country]
  const url = new URL('https://web.np.playstation.com/api/graphql/v1/op')
  url.searchParams.set('operationName', 'getSearchResults')
  url.searchParams.set('variables', JSON.stringify({
    countryCode: country.toLowerCase(), languageCode, nextCursor: '', pageOffset: 0, pageSize: 24, searchTerm,
  }))
  // PlayStation Store identifies its public search query by its persisted hash.
  url.searchParams.set('extensions', JSON.stringify({
    persistedQuery: { version: 1, sha256Hash: '4df6284f982e57bec70f23c77e2c219dc792eb19af7fb3d3a81767aa3f1958aa' },
  }))
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json', 'X-PSN-Store-Locale-Override': languageCode + '-' + country },
    signal: AbortSignal.timeout(5000), redirect: 'error',
  })
  if (!response.ok) throw new Error()
  const { data } = storeResults.parse(await response.json())
  return data.universalSearch.results.flatMap(result => {
    const {data: item} = storeGame.safeParse(result)
    return item && (item.__typename === 'Concept' || item.storeDisplayClassification) ? [item] : []
  })
}

export async function searchPsn(searchTerm: string) {
  const games: Wish[] = []
  for (const item of await psnProducts(searchTerm)) {
    const title = item.name.replace(/[®™]/g, '').trim()
    const game: Wish = { title, cover: storeCover(item.media), platform: 'PSN', psnId: item.id }
    if (!title || games.some(other => sameGame(other, game))) continue
    games.push(game)
    if (games.length === 10) break
  }
  return games
}

const library = z.object({
  trophyTitles: z.array(z.object({
    npCommunicationId: id,
    trophyTitleName: name,
    category,
    trophyTitlePlatform: z.string().max(80).optional(),
    trophyTitleIconUrl: cover,
    earnedTrophies: trophies.optional(),
    definedTrophies: trophies.optional(),
    hiddenFlag: z.boolean().optional(),
  })).max(20000).default([]),
  titles: z.array(z.object({
    titleId: id,
    name,
    imageUrl: cover,
    category,
    playDuration: z.string().max(40).nullish(),
    lastPlayedDateTime: z.string().max(64).nullish(),
  })).max(20000).default([]),
})

function isGame(item: { category?: string | null }) {
  // Older exports and trophy lists can omit the category entirely.
  return !item.category || /(?:^|_)(game|gd)$/i.test(item.category)
}

function minutes(duration: string | null | undefined) {
  if (!duration) return 0
  const parts = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(duration)
  if (!parts || duration.endsWith('T')) throw new Error('Invalid PlayStation play duration.')
  const [, days = '0', hours = '0', mins = '0', seconds = '0'] = parts
  const total = Math.round(Number(days) * 1440 + Number(hours) * 60 + Number(mins) + Number(seconds) / 60)
  if (total > 100_000_000) throw new Error('PlayStation play duration exceeds the limit.')
  return total
}

export function titleKey(title: string, platform?: string) {
  const key = title.replace(/[®™]/g, '').trim().toLowerCase()
  return platform === undefined ? key : key + ':' + platform.trim().toLowerCase()
}

function uniqueEditions<T extends Pick<ImportedGame, 'title' | 'psnPlatform'>>(games: T[], by: 'title' | 'platform' = 'platform') {
  const editions = new Map<string, T | null>()
  for (const game of games) {
    const platforms = by === 'title' ? [undefined] : game.psnPlatform?.split(',') ?? ['']
    for (const platform of platforms) {
      const key = titleKey(game.title, platform)
      editions.set(key, editions.has(key) ? null : game)
    }
  }
  return editions
}

// Manual entries have no console generation. Only link a title with one possible edition.
export function matchManualPsn(games: Game[], items: ImportedGame[], matches: Map<string, Game>, removed: Set<string>) {
  const stored = uniqueEditions(games, 'title')
  for (const [key, item] of uniqueEditions(items, 'title')) {
    const game = stored.get(key)
    if (!key || !item || !game || game.externalId || game.hidden || game.detached) continue
    if (matches.has(item.externalId) || (item.psnPlayId && matches.has(item.psnPlayId))) continue
    if (removed.has('title:' + key) || removed.has(item.externalId) || (item.psnPlayId && removed.has(item.psnPlayId))) continue
    matches.set(item.externalId, game)
  }
}

// Keep both PSN identifiers so later imports work with either history or trophies alone.
export function psnMatches(previous: Game[], incoming: ImportedGame[]) {
  const stored = uniqueEditions(previous.filter(game => game.externalId))
  const matches = new Map<string, Game>()
  for (const [key, item] of uniqueEditions(incoming)) {
    const game = stored.get(key)
    if (!item?.psnPlatform || !game?.psnPlatform) continue
    const addPlaytime = !game.psnPlayId && item.psnPlayId === item.externalId
    const addTrophies = game.psnPlayId === game.externalId && !item.psnPlayId
    if (addPlaytime || addTrophies) matches.set(item.externalId, game)
  }
  return matches
}

export function parsePsn(input: unknown): ImportedGame[] {
  if (Array.isArray(input)) {
    input = input[0]?.npCommunicationId ? { trophyTitles: input } : { titles: input }
  }
  const result = library.safeParse(input)
  if (!result.success) throw new Error('Choose a PSN JSON file with trophyTitles or titles.')
  const games = new Map<string, ImportedGame>()
  for (const item of result.data.trophyTitles) {
    if (item.hiddenFlag || !isGame(item)) continue
    games.set(item.npCommunicationId, {
      externalId: item.npCommunicationId,
      psnPlatform: item.trophyTitlePlatform,
      title: item.trophyTitleName,
      cover: item.trophyTitleIconUrl,
      minutes: 0,
      earned: item.earnedTrophies,
      total: item.definedTrophies,
    })
  }

  const sets = uniqueEditions([...games.values()])
  const titles = new Map(result.data.titles.filter(isGame).map(item => [item.titleId, item]))
  const history = [...titles.values()].map(item => {
    const inferred = item.titleId.startsWith('PPSA') ? 'PS5' : item.titleId.startsWith('CUSA') ? 'PS4' : ''
    const lastPlayed = Date.parse(item.lastPlayedDateTime ?? '')
    return {
      externalId: item.titleId,
      psnPlayId: item.titleId,
      psnPlatform: item.category?.split('_')[0] || inferred,
      title: item.name,
      cover: item.imageUrl,
      minutes: minutes(item.playDuration),
      lastPlayed: Number.isFinite(lastPlayed) ? lastPlayed : undefined,
    }
  })
  const editions = uniqueEditions(history)
  for (const item of history) {
    const key = titleKey(item.title, item.psnPlatform)
    const match = editions.get(key) && sets.get(key)
    const externalId = match?.externalId ?? item.externalId
    games.set(externalId, {
      ...match,
      ...item,
      externalId,
      cover: item.cover || match?.cover || '',
    })
  }
  if (!games.size) throw new Error('No visible games found. Choose PSN trophy or play history data.')
  return [...games.values()]
}

let tokens: AuthTokensResponse | undefined
let expiresAt = 0
let signingIn: Promise<AuthTokensResponse> | undefined

async function authorize(npsso: string) {
  if (tokens && Date.now() < expiresAt) return tokens
  try {
    tokens = tokens
      ? await exchangeRefreshTokenForAuthTokens(tokens.refreshToken)
      : await exchangeAccessCodeForAuthTokens(await exchangeNpssoForAccessCode(npsso))
    if (!tokens.accessToken) throw new Error()
    expiresAt = Date.now() + (tokens.expiresIn - 60) * 1000
    return tokens
  } catch {
    tokens = undefined
    throw new Error('PlayStation sign-in failed. Ask the server owner to reconnect PSN.')
  }
}

async function pages<T>(load: (offset: number) => Promise<{ rows: T[], total: number }>) {
  const rows: T[] = []
  for (let page = 0; page < 100; page++) {
    const result = await load(rows.length)
    rows.push(...result.rows)
    if (!result.rows.length || rows.length >= result.total) return rows
  }
  throw new Error('PlayStation returned too many pages.')
}

const profileError = 'Could not read public PSN games. Check the online ID and game privacy settings, then try again.'

async function publicProfile(profile: string) {
  const onlineId = profile.trim()
  if (!/^[a-z][\w-]{2,15}$/i.test(onlineId)) throw new Error('Enter a valid PSN online ID.')
  const npsso = process.env.PSN_NPSSO?.trim()
  if (!npsso) throw new Error('PSN sync is not configured. Import a JSON file instead.')
  signingIn ??= authorize(npsso).finally(() => { signingIn = undefined })
  const auth = await signingIn

  try {
    const { profile: account } = await getProfileFromUserName(auth, onlineId)
    const { accountId } = account
    if (account.onlineId.toLowerCase() !== onlineId.toLowerCase() || !/^\d+$/.test(accountId)) throw new Error()
    // A service account may see its own or its friends' private games.
    if (account.friendRelation !== 'no') throw new Error()
    const details = await getProfileFromAccountId(auth, accountId)
    if (details.isMe !== false) throw new Error()
    return { auth, accountId, avatarUrls: account.avatarUrls, avatars: details.avatars }
  } catch {
    throw new Error(profileError)
  }
}

export async function psnAvatar(profile: string) {
  const { avatarUrls, avatars } = await publicProfile(profile)
  const options = [
    ...(avatars ?? []),
    ...(avatarUrls ?? []).map(item => ({ size: item.size, url: item.avatarUrl })),
  ]
  const preferred = ['xl', 'l', 'm', 's']
  const best = preferred.map(size => options.find(item => item.size.toLowerCase() === size)).find(Boolean)
  return cover.parse((best ?? options[0])?.url)
}

export async function fetchPsn(profile: string): Promise<ImportedGame[]> {
  const { auth, accountId } = await publicProfile(profile)
  try {
    const [trophyTitles, titles] = await Promise.all([
      pages(async offset => {
        const data = await getUserTitles(auth, accountId, { limit: 800, offset })
        return { rows: data.trophyTitles, total: data.totalItemCount }
      }),
      pages(async offset => {
        const data = await getUserPlayedGames(auth, accountId, { limit: 200, offset })
        return { rows: data.titles, total: data.totalItemCount }
      }),
    ])
    return parsePsn({ trophyTitles, titles })
  } catch (error) {
    if (error instanceof Error && /too many subrequests/i.test(error.message)) {
      throw new Error('This PSN library is too large to sync online. Import a JSON file instead.')
    }
    throw new Error(profileError)
  }
}
