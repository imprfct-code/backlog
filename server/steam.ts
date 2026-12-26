import { z } from 'zod'
import type { Game, ImportedGame } from '../shared.ts'

const achievements = z.array(z.object({ achieved: z.union([z.literal([0, 1]), z.boolean()]) }))
const playerStats = z.object({ achievements: achievements.optional() })
const statsResponse = z.object({ playerstats: playerStats })
const steamGame = z.object({
  appid: z.uint32().positive(),
  name: z.string().trim().optional(),
  playtime_forever: z.uint32().max(100_000_000).default(0),
  playtime_2weeks: z.uint32().default(0),
  rtime_last_played: z.uint32().default(0),
  has_community_visible_stats: z.boolean().optional(),
  achievements: achievements.optional(),
  playerstats: playerStats.optional(),
})
type SteamGame = z.infer<typeof steamGame>

const library = z.object({
  game_count: z.uint32().optional(),
  games: z.array(steamGame).optional(),
})

function ownedGames(input: unknown) {
  const data = typeof input === 'object' && input && 'response' in input ? input.response : input
  const parsed = library.safeParse(Array.isArray(data) ? { games: data } : data)
  if (!parsed.success) throw new Error('Choose a valid Steam GetOwnedGames JSON file.')
  const { games, game_count } = parsed.data
  if (!games?.length) {
    if (game_count === 0 || games?.length === 0) throw new Error('Steam returned an empty library.')
    throw new Error('Check your Steam profile and set Game details to Public.')
  }
  if (!games.some(game => game.name)) {
    throw new Error('Export GetOwnedGames with include_appinfo enabled to include game names.')
  }
  return [...new Map(games.map(game => [game.appid, game])).values()]
}

function toGame(game: SteamGame): ImportedGame {
  const stats = game.playerstats?.achievements ?? game.achievements
  const imported: ImportedGame = {
    externalId: String(game.appid),
    title: game.name || `Steam app ${game.appid}`,
    cover: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/library_600x900.jpg`,
    minutes: game.playtime_forever,
  }
  if (game.rtime_last_played) imported.lastPlayed = game.rtime_last_played * 1000
  if (stats?.length) {
    imported.earned = stats.filter(item => item.achieved).length
    imported.total = stats.length
  }
  return imported
}

export function parseSteam(input: unknown): ImportedGame[] {
  return ownedGames(input).map(toGame)
}

async function request(method: string, params: Record<string, string>, signal = AbortSignal.timeout(8000)) {
  const key = process.env.STEAM_API_KEY?.trim()
  if (!key) throw new Error('Steam sync needs a server API key. You can import a JSON file instead.')
  const url = new URL(`https://api.steampowered.com/${method}/`)
  url.search = new URLSearchParams(params).toString()
  const response = await fetch(url, {
    headers: { 'x-webapi-key': key },
    redirect: 'error',
    signal,
  }).catch(() => null)
  if (!response) throw new Error('Could not reach Steam. Try again later.')
  if (response.ok) return response.json().catch(() => null)
  await response.body?.cancel().catch(() => {})
  if (response.status === 401 || response.status === 403) {
    throw new Error('Steam denied access. Check the server API key.')
  }
  if (response.status === 429) throw new Error('Steam has reached its request limit. Try again later.')
  if (response.status === 400) return null
  throw new Error('Steam cannot load your games right now. Try again later.')
}

async function resolveSteamId(profile: string, signal?: AbortSignal) {
  const input = profile.trim()
  const link = /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/(id|profiles)\/([\w-]+)(?:\/games)?\/?(?:[?#].*)?$/i.exec(input)
  const value = link?.[2] ?? input
  const kind = link?.[1]?.toLowerCase()
  if (kind !== 'id' && /^\d{17}$/.test(value)) {
    const accountId = BigInt(value) - 76_561_197_960_265_728n
    if (accountId > 0n && accountId <= 0xffff_ffffn) return value
    throw new Error('Enter a valid SteamID64.')
  }
  if (kind === 'profiles' || !/^[\w-]{1,64}$/.test(value)) {
    throw new Error('Enter a Steam profile URL, custom URL name or SteamID64.')
  }
  const result = await request('ISteamUser/ResolveVanityURL/v1', { vanityurl: value }, signal)
  const resolved = z.object({ response: z.object({ steamid: z.string().regex(/^\d{17}$/) }) }).safeParse(result)
  if (!resolved.success) throw new Error('Steam could not find that profile. Check the URL or use a SteamID64.')
  return resolved.data.response.steamid
}

export async function steamAvatar(profile: string, signal: AbortSignal) {
  const steamid = await resolveSteamId(profile, signal)
  const result = await request('ISteamUser/GetPlayerSummaries/v2', { steamids: steamid }, signal)
  const playerSchema = z.object({
    steamid: z.string(),
    avatarfull: z.string().optional(),
    avatarmedium: z.string().optional(),
    avatar: z.string().optional(),
  })
  const { response: { players } } = z.object({ response: z.object({ players: z.array(playerSchema) }) }).parse(result)
  const player = players.find(item => item.steamid === steamid)
  return player?.avatarfull || player?.avatarmedium || player?.avatar
}

function achievementQueue(games: SteamGame[], stored: Map<string, Game>, automatic: boolean) {
  const played = games
    .filter(game => game.has_community_visible_stats !== false && (game.playtime_forever || game.rtime_last_played))
    .sort((a, b) =>
      b.rtime_last_played - a.rtime_last_played ||
      b.playtime_2weeks - a.playtime_2weeks ||
      b.playtime_forever - a.playtime_forever
    )

  if (automatic) {
    const yesterday = Date.now() - 86_400_000
    const changed: SteamGame[] = []
    const recent: SteamGame[] = []
    const missing: SteamGame[] = []
    for (const game of played) {
      const previous = stored.get(String(game.appid))
      const lastPlayed = game.rtime_last_played * 1000
      if (!previous || lastPlayed > (previous.lastPlayed ?? 0) || game.playtime_forever > previous.minutes) changed.push(game)
      else if (lastPlayed >= yesterday) recent.push(game)
      else if (!previous.total) missing.push(game)
    }
    return [...changed, ...recent, ...missing].slice(0, 10)
  }

  // Refresh recent games first, then fill gaps in large libraries across successive imports.
  const older = played.slice(10)
  const hasStats = (game: SteamGame) => stored.get(String(game.appid))?.total != null
  return [
    ...played.slice(0, 10),
    ...older.filter(game => !hasStats(game)),
    ...older.filter(hasStats),
  ].slice(0, 30)
}

async function loadAchievements(steamid: string, queue: SteamGame[]) {
  const signal = AbortSignal.timeout(10_000)
  for (let i = 0; i < queue.length && !signal.aborted; i += 3) {
    const batch = queue.slice(i, i + 3)
    const results = await Promise.allSettled(batch.map(async game => {
      const params = { steamid, appid: String(game.appid) }
      const result = await request('ISteamUserStats/GetPlayerAchievements/v1', params, signal)
      const stats = statsResponse.safeParse(result)
      if (stats.success) game.playerstats = stats.data.playerstats
    }))
    if (results.some(result => result.status === 'rejected')) break
  }
}

export async function fetchSteam(
  profile: string,
  library: Game[],
  mode: 'import' | 'manual' | 'auto',
): Promise<ImportedGame[]> {
  const steamid = await resolveSteamId(profile)
  const result = await request('IPlayerService/GetOwnedGames/v1', {
    input_json: JSON.stringify({ steamid, include_appinfo: true, include_played_free_games: true }),
  })
  if (!result) throw new Error('Steam could not load your library. Check your profile and try again.')
  const stored = new Map<string, Game>()
  for (const game of library) {
    if (game.externalId) stored.set(game.externalId, game)
  }
  const games = ownedGames(result).filter(game => mode === 'import' || stored.has(String(game.appid)))
  const visible = games.filter(game => !stored.get(String(game.appid))?.hidden)
  await loadAchievements(steamid, achievementQueue(visible, stored, mode === 'auto'))
  return games.map(toGame)
}
