import { once } from 'node:events'
import type { Express, RequestHandler } from 'express'
import { z } from 'zod'
import { trackSync } from '../activity.ts'
import {
  applyProgress, sources, syncIntervalHours, type Game, type GameProgress, type ImportedGame, type Source, type SyncStatus,
} from '../shared.ts'
import { requireUser } from './auth.ts'
import type { Database } from './database.ts'
import { fetchPsn, matchManualPsn, psnMatches } from './psn.ts'
import { fetchSteam } from './steam.ts'

const interval = syncIntervalHours * 60 * 60 * 1000
const connection = z.object({
  userId: z.string(),
  platform: z.enum(sources),
  profile: z.string(),
  syncId: z.string(),
  syncedAt: z.number().nullable(),
  attemptedAt: z.number(),
})
type Connection = z.infer<typeof connection>

function progress({id, externalId, psnPlayId, psnPlatform, minutes, lastPlayed, earned, total, activity}: Game): GameProgress {
  return {id, externalId, psnPlayId, psnPlatform, minutes, lastPlayed, earned, total, activity}
}

export function indexImports(platform: Source, games: Game[], items: ImportedGame[]) {
  const matches = platform === 'PSN' ? psnMatches(games, items) : new Map<string, Game>()
  for (const game of games) {
    if (game.externalId) matches.set(game.externalId, game)
    if (game.psnPlayId) matches.set(game.psnPlayId, game)
  }
  return matches
}

export function registerProgress(app: Express, db: Database, limit: RequestHandler,
  readGames: (userId: string, platform: Source) => Game[],
  removedIds: (userId: string, platform: Source) => Set<string>) {
  db.transaction(() => {
    const columns = db.prepare('PRAGMA table_info(import_profiles)').all()
    if (!columns.some(column => column.name === 'synced_at')) {
      db.exec('ALTER TABLE import_profiles ADD COLUMN synced_at INTEGER')
      db.exec('ALTER TABLE import_profiles ADD COLUMN attempted_at INTEGER NOT NULL DEFAULT 0')
    }
    db.exec('CREATE INDEX IF NOT EXISTS sync_queue ON import_profiles(attempted_at) WHERE profile IS NOT NULL')
  })

  const linked = `
    SELECT user_id AS userId, platform, profile, sync_id AS syncId, synced_at AS syncedAt, attempted_at AS attemptedAt
    FROM import_profiles WHERE profile IS NOT NULL
  `
  const profiles = db.prepare(linked + ' AND user_id = ?')
  const oldest = db.prepare(linked + ' ORDER BY attempted_at LIMIT 1')
  const finish = db.prepare(`
    UPDATE import_profiles SET attempted_at = ?, synced_at = COALESCE(?, synced_at)
    WHERE user_id = ? AND platform = ? AND sync_id = ? RETURNING user_id
  `)
  const update = db.prepare('UPDATE games SET game = ? WHERE user_id = ? AND id = ?')
  const running = new Set<string>()

  function connections(userId: string) {
    return profiles.all(userId).map(row => connection.parse(row))
  }

  function status(userId: string): SyncStatus {
    return Object.fromEntries(connections(userId).map(({platform, syncedAt, attemptedAt}) =>
      [platform, {syncedAt, failed: attemptedAt > (syncedAt ?? 0)}]))
  }

  function syncGames(userId: string, platform: Source, includeManual = false) {
    return readGames(userId, platform).filter(game => (game.externalId || includeManual) && !game.detached && !game.hidden)
  }

  async function load({userId, platform, profile, syncId}: Pick<Connection, 'userId' | 'platform' | 'profile' | 'syncId'>,
    mode: 'import' | 'manual' | 'auto') {
    const games = mode === 'import' ? readGames(userId, platform) : syncGames(userId, platform, platform === 'PSN')
    if (mode !== 'import' && !games.length) return []
    running.add(syncId)
    try {
      if (platform === 'Steam') return await fetchSteam(profile, games, mode)
      const timeout = once(AbortSignal.timeout(30_000), 'abort').then(() => {
        throw new Error('PlayStation took too long to respond. Try again later.')
      })
      return await Promise.race([fetchPsn(profile), timeout])
    } finally {
      running.delete(syncId)
    }
  }

  async function sync(link: Connection, mode: 'manual' | 'auto') {
    const {userId, platform, syncId} = link
    if (running.has(syncId)) return {error: platform + ' is already syncing.'}
    try {
      const items = await load(link, mode)
      return db.transaction(() => {
        const now = Date.now()
        if (!finish.get(now, now, userId, platform, syncId)) return {error: platform + ' connection changed.'}
        // Re-read after the network request so edits, hides and deletions take effect.
        const games = readGames(userId, platform)
        const matches = indexImports(platform, games, items)
        if (platform === 'PSN' && games.some(game => !game.externalId && !game.hidden && !game.detached)) {
          matchManualPsn(games, items, matches, removedIds(userId, platform))
        }
        // PSN may send trophies and play history separately for the same game.
        const changed = new Map<string, Game>()
        for (const item of items) {
          const match = matches.get(item.externalId) ?? (item.psnPlayId ? matches.get(item.psnPlayId) : undefined)
          if (!match || match.hidden || match.detached) continue
          const previous = changed.get(match.id) ?? match
          const game = applyProgress(previous, item)
          if (game !== previous) changed.set(game.id, trackSync(game, previous))
        }
        for (const game of changed.values()) update.run(JSON.stringify(game), userId, game.id)
        return {updated: changed.size}
      })
    } catch {
      finish.get(Date.now(), null, userId, platform, syncId)
      return {error: platform + ' sync failed.'}
    }
  }

  app.post('/api/sync', requireUser, limit, async (_req, res) => {
    const userId = res.locals.user.id
    const links = connections(userId)
    if (!links.length) {
      res.status(409).json({error: 'Connect Steam or PlayStation to sync progress.'})
      return
    }
    const results = await Promise.all(links.map(link => sync(link, 'manual')))
    const updated = results.reduce((sum, result) => sum + (result.updated ?? 0), 0)
    const errors = results.flatMap(result => result.error ? [result.error] : [])
    const games = links.flatMap(({platform}) => syncGames(userId, platform).map(progress))
    res.json({sync: status(userId), games, updated, errors})
  })

  app.get('/api/sync', requireUser, (req, res) => {
    const userId = res.locals.user.id
    const sync = status(userId)
    const games = sources.flatMap(platform => (sync[platform]?.syncedAt ?? 0) > Number(req.query.since ?? 0)
      ? syncGames(userId, platform).map(progress) : [])
    res.json({sync, games})
  })

  async function syncNext() {
    const row = oldest.get()
    if (row && Number(row.attemptedAt) + interval <= Date.now()) await sync(connection.parse(row), 'auto')
    const next = Number(oldest.get()?.attemptedAt ?? Date.now()) + interval
    return Math.max(next, Date.now() + 30_000)
  }

  return {status, load, syncNext}
}
