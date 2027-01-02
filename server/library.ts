import { randomUUID } from 'node:crypto'
import type { Express } from 'express'
import { z } from 'zod'
import { trackEdit, trackSync } from '../activity.ts'
import { catalog, catalogId, validCover } from '../catalog.ts'
import {
  applyGameChanges, changeGameVisibility, mergedProgress, platforms, resolveStatus, sources, statuses,
  type Game, type ImportedGame, type Review, type Source, type TierRow,
} from '../shared.ts'
import { lookup, sameGame } from '../wishlist.ts'
import type { Database } from './database.ts'
import { limitRequests } from './limits.ts'
import { requireUser } from './auth.ts'
import { avatarFor } from './avatars.ts'
import { appendGame, readLists, removeFromLists } from './lists.ts'
import { readPlan, removeFromPlan, storedPlan } from './plan.ts'
import { indexImports, registerProgress } from './progress.ts'
import { parsePsn, titleKey } from './psn.ts'
import { parseSteam } from './steam.ts'
import { lookupTime, type TimeIndex, type TimeLoader } from './times.ts'
import { readTiers, removeFromTiers } from './tiers.ts'
import { clearWishAndDismissal, readWishlist } from './wishlist.ts'

const reviewInput = z.strictObject({
  text: z.string().trim().min(1).max(4000),
  rating: z.int().min(1).max(5),
  isPublic: z.boolean().default(false),
  updatedAt: z.unknown().optional(),
}).transform(({ text, rating, isPublic }) => ({ text, rating, isPublic }))

const gameInput = z.strictObject({
  title: z.string().trim().min(1).max(256),
  cover: z.string().max(2048).refine(validCover),
  platform: z.enum(platforms),
  status: z.enum(statuses),
  statusMode: z.enum(['auto', 'manual']).optional(),
  minutes: z.int().min(0).max(100_000_000),
  hours: z.number().positive().max(100_000).nullable(),
  genre: z.string().trim().max(100),
  notes: z.string().max(10_000),
  review: reviewInput.nullish(),
  favorite: z.boolean(),
})
const createGame = gameInput.extend({listId: z.uuid().optional()})
const gamePatch = gameInput.partial().extend({
  addMinutes: z.int().min(1).max(100_000_000).optional(),
  finish: z.strictObject({
    year: z.int().min(1970), month: z.int().min(1).max(12).nullable(),
  }).refine(({year, month}) => Date.UTC(year, (month ?? 1) - 1) <= Date.now()).optional(),
}).refine(data => data.addMinutes === undefined || data.minutes === undefined)
const selection = z.strictObject({
  ids: z.array(z.string().min(1).max(128)).min(1).max(20_000),
})
const statusUpdate = selection.extend({
  status: z.enum([...statuses, 'auto']),
})
const visibilityUpdate = selection.extend({
  hidden: z.boolean(),
  archived: z.boolean().optional(),
})
const importPlatform = z.enum(sources)
const importInput = z.strictObject({
  platform: importPlatform,
  archive: z.boolean().optional(),
  profile: z.string().trim().min(1).max(500).optional(),
  data: z.unknown().optional(),
}).refine(input => (input.profile === undefined) !== (input.data === undefined))

function updateReview(review?: Review | null, previous?: Review | null) {
  if (review === undefined) return previous
  if (review === null) return null
  if (previous && previous.text === review.text && previous.rating === review.rating &&
    previous.isPublic === review.isPublic) return previous
  return { ...review, updatedAt: Date.now() }
}

function mergeGame(platform: Source, item: ImportedGame, previous?: Game): Game {
  const entry = platform === 'Steam'
    ? catalog.find(game => String(game.appId) === item.externalId)
    : catalog.find(game => titleKey(game.title) === titleKey(item.title))
  const playHistoryOnly = item.psnPlayId === item.externalId
  return trackSync(resolveStatus({
    id: randomUUID(),
    createdAt: Date.now(),
    title: item.title,
    platform,
    status: 'Backlog',
    statusMode: 'auto',
    favorite: false,
    notes: '',
    ...previous,
    detached: undefined,
    externalId: playHistoryOnly ? previous?.externalId ?? item.externalId : item.externalId,
    psnPlayId: item.psnPlayId ?? previous?.psnPlayId,
    psnPlatform: item.psnPlatform ?? previous?.psnPlatform,
    hours: previous?.hours ?? entry?.hours ?? null,
    genre: previous?.genre || entry?.genre || '',
    cover: previous?.cover || entry?.cover || item.cover,
    ...mergedProgress(item, previous),
  }), previous)
}

function rarelyPlayed(game: Game, times?: TimeIndex) {
  if (!game.externalId || game.hidden || game.detached || game.kept || game.statusMode !== 'auto' ||
      game.favorite || game.notes || game.review || game.minutes > 180) return false
  if (game.lastPlayed && Date.now() - game.lastPlayed < 90 * 86_400_000) return false
  // Trophy-only exports don't tell us how long someone played.
  if (!game.minutes && (game.platform === 'PSN' || game.earned || game.lastPlayed)) return false
  if (game.earned && (!game.total || game.earned >= game.total / 4)) return false
  const steamId = game.platform === 'Steam' ? game.externalId : undefined
  const story = game.hours ? game.hours * 60 : times && lookupTime(times, game.title, steamId)?.main
  return !story || game.minutes < story / 2
}

function protectedGames(db: Database, userId: string) {
  const ids = new Set(readLists(db, userId).flatMap(list => list.ids))
  for (const step of storedPlan(db, userId)?.steps ?? []) ids.add(step.id)
  const profile = db.prepare('SELECT settings FROM profiles WHERE user_id = ?').get(userId)
  if (profile) for (const id of JSON.parse(profile.settings as string).showcase) ids.add(id)
  const avatar = db.prepare('SELECT game_id FROM avatars WHERE user_id = ?').get(userId)
  if (typeof avatar?.game_id === 'string') ids.add(avatar.game_id)
  const tier = db.prepare('SELECT rows FROM tier_lists WHERE user_id = ?').get(userId)
  if (tier) {
    const rows: TierRow[] = JSON.parse(tier.rows as string)
    for (const row of rows) for (const id of row.ids) ids.add(id)
  }
  return ids
}

export function registerLibrary(app: Express, db: Database, load: TimeLoader) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS games (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      game TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS games_by_provider
      ON games(user_id, json_extract(game, '$.platform'), json_extract(game, '$.externalId'));
    CREATE INDEX IF NOT EXISTS games_feed ON games(json_extract(game, '$.review.updatedAt') DESC)
      WHERE json_extract(game, '$.review.isPublic') = 1;
    CREATE INDEX IF NOT EXISTS playing_consoles ON games(json_extract(game, '$.title'))
      WHERE json_extract(game, '$.hidden') IS NOT 1 AND json_extract(game, '$.status') = 'Playing'
        AND json_extract(game, '$.platform') IN ('PSN', 'Xbox', 'Nintendo');
    CREATE VIEW IF NOT EXISTS visible_games AS
      SELECT rowid AS game_rowid, * FROM games WHERE json_extract(game, '$.hidden') IS NOT 1;
    CREATE TABLE IF NOT EXISTS playing_order (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      ids TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS removed_games (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      platform TEXT NOT NULL,
      external_id TEXT NOT NULL,
      PRIMARY KEY (user_id, platform, external_id)
    );
    CREATE TABLE IF NOT EXISTS import_profiles (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      platform TEXT NOT NULL,
      profile TEXT,
      sync_id TEXT NOT NULL,
      synced_at INTEGER,
      attempted_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, platform)
    );
  `)
  const select = db.prepare('SELECT game FROM games WHERE user_id = ? ORDER BY rowid DESC')
  const playingOrder = db.prepare('SELECT ids FROM playing_order WHERE user_id = ?')
  const savePlayingOrder = db.prepare(`
    INSERT INTO playing_order (user_id, ids)
    SELECT ?1, ?2 WHERE json_array_length(?2) = (
      SELECT count(*) FROM visible_games WHERE user_id = ?1 AND id IN (SELECT value FROM json_each(?2))
    )
    ON CONFLICT (user_id) DO UPDATE SET ids = excluded.ids RETURNING user_id
  `)
  const platformGames = db.prepare("SELECT game FROM games WHERE user_id = ? AND json_extract(game, '$.platform') = ?")
  const find = db.prepare('SELECT game FROM games WHERE user_id = ? AND id = ?')
  const remove = db.prepare('DELETE FROM games WHERE user_id = ? AND id = ?')
  const exclude = db.prepare('INSERT OR IGNORE INTO removed_games (user_id, platform, external_id) VALUES (?, ?, ?)')
  const exclusions = db.prepare('SELECT external_id FROM removed_games WHERE user_id = ? AND platform = ?')
  const upsert = db.prepare(`
    INSERT INTO games (user_id, id, game) VALUES (?, ?, ?)
    ON CONFLICT (user_id, id) DO UPDATE SET game = excluded.game
    WHERE games.game <> excluded.game
  `)

  function readGame(row: Record<string, unknown>): Game {
    return resolveStatus(JSON.parse(row.game as string))
  }

  function list(userId: string): Game[] {
    return select.all(userId).map(readGame)
  }

  function gamesFor(userId: string, platform: Source) {
    return platformGames.all(userId, platform).map(readGame)
  }

  function removedIds(userId: string, platform: Source) {
    return new Set(exclusions.all(userId, platform).map(row => String(row.external_id)))
  }

  const limit = limitRequests(db, 'sync', {
    limit: 6,
    windowMs: 10 * 60 * 1000,
    keyGenerator: (_req, res) => res.locals.user.id,
    skip: req => req.route.path === '/api/import' && !req.body?.profile,
    message: 'Too many sync requests. Try again in 10 minutes.',
  })
  const progress = registerProgress(app, db, limit, gamesFor, removedIds)

  function duplicateMessage(userId: string, game: Game) {
    for (const row of platformGames.iterate(userId, game.platform)) {
      const existing = readGame(row)
      if (existing.id === game.id || !sameGame(existing, game)) continue
      if (existing.hidden) return 'Restore this game from Archive first.'
      return 'This game is already in your library on ' + game.platform + '.'
    }
  }

  function save(userId: string, game: Game, previous?: Game) {
    upsert.run(userId, game.id, JSON.stringify(game))
    if (!previous || previous.title !== game.title || previous.platform !== game.platform) {
      clearWishAndDismissal(db, userId, game)
    }
  }

  function readLibrary(userId: string) {
    const games = list(userId)
    const hidden = exclusions.all(userId, 'Catalog').map(row => Number(row.external_id))
    const order = playingOrder.get(userId)
    return {games, hidden, lists: readLists(db, userId), plan: readPlan(db, userId, games),
      playingOrder: order ? JSON.parse(order.ids as string) : [],
      ...readTiers(db, userId), sync: progress.status(userId)}
  }

  app.get('/api/bootstrap', (req, res) => {
    const user = res.locals.user
    if (!user || (req.query.tier && req.query.tier !== user.username)) {
      res.json({user: null})
      return
    }
    res.json({user: {...user, avatar: avatarFor(db, user.id)}, library: readLibrary(user.id)})
  })

  app.get('/api/games', requireUser, (_req, res) => {
    res.json(readLibrary(res.locals.user.id))
  })

  app.put('/api/games/playing-order', requireUser, (req, res) => {
    const { data } = selection.safeParse(req.body)
    if (!data || !savePlayingOrder.get(res.locals.user.id, JSON.stringify(data.ids))) {
      res.status(400).json({ error: 'Choose games from your library.' })
      return
    }
    res.sendStatus(204)
  })

  app.post('/api/games', requireUser, (req, res) => {
    const { data } = createGame.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Check the game details and try again.' })
      return
    }
    const userId = res.locals.user.id
    const {listId, ...details} = data
    const game = trackEdit(resolveStatus({
      ...details,
      review: updateReview(data.review),
      statusMode: data.statusMode ?? 'manual',
      id: randomUUID(),
      createdAt: Date.now(),
    }))
    const result = db.transaction(() => {
      const error = duplicateMessage(userId, game)
      if (error) return {error}
      const lists = listId ? appendGame(db, userId, listId, game.id) : undefined
      if (listId && !lists) return {error: 'Choose another list or add the game without a list.'}
      save(userId, game)
      return {game, lists}
    })
    res.status('error' in result ? 409 : 201).json(result)
  })

  app.post('/api/games/status', requireUser, (req, res) => {
    const { data } = statusUpdate.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Select up to 20,000 games and a valid status.' })
      return
    }
    const userId = res.locals.user.id
    const ids = new Set(data.ids)
    const { status } = data
    const games = db.transaction(() => {
      const library = list(userId)
      if (library.filter(game => ids.has(game.id)).length !== ids.size) return
      if (status === 'Continuous') removeFromPlan(db, userId, ids)
      return library.map(game => {
        if (!ids.has(game.id)) return game
        const updated = applyGameChanges(game, status === 'auto'
          ? { statusMode: 'auto' }
          : { status, statusMode: 'manual' })
        save(userId, updated, game)
        return updated
      })
    })
    if (!games) {
      res.status(404).json({ error: 'One or more games were not found.' })
      return
    }
    res.json({ games })
  })

  app.patch('/api/games/:id', requireUser, (req, res) => {
    const userId = res.locals.user.id
    const row = find.get(userId, String(req.params.id))
    if (!row) {
      res.status(404).json({ error: 'Game not found.' })
      return
    }
    const previous = readGame(row)
    const { data } = gamePatch.safeParse(req.body)
    if (!data || !Object.keys(data).length || (data.addMinutes && previous.minutes + data.addMinutes > 100_000_000)) {
      res.status(400).json({ error: 'Check the game details and try again.' })
      return
    }
    if (previous.externalId && data.platform && data.platform !== previous.platform) {
      if (!previous.detached) {
        res.status(400).json({ error: 'Disconnect the import before changing platforms.' })
        return
      }
      delete previous.externalId
      delete previous.psnPlayId
      delete previous.psnPlatform
      delete previous.detached
    }
    const game = applyGameChanges(previous, {
      ...data,
      review: updateReview(data.review, previous.review),
      statusMode: data.statusMode ?? (data.status ? 'manual' : previous.statusMode),
    })
    const duplicate = db.transaction(() => {
      if (game.platform !== previous.platform || game.title !== previous.title) {
        const error = duplicateMessage(userId, game)
        if (error) return error
      }
      save(userId, game, previous)
      if (previous.review && !game.review) {
        db.prepare('DELETE FROM events WHERE user_id = ? AND game_id = ?').run(userId, game.id)
      }
      if (game.status === 'Continuous' && previous.status !== 'Continuous') {
        removeFromPlan(db, userId, new Set([game.id]))
      }
    })
    if (duplicate) {
      res.status(409).json({ error: duplicate })
      return
    }
    res.json({ game })
  })

  function removeGames(userId: string, games: Game[]) {
    if (!games.length) return
    const ids = new Set(games.map(game => game.id))
    for (const game of games) {
      const entry = catalogId(game)
      if (entry) exclude.run(userId, 'Catalog', String(entry))
      if (game.externalId) exclude.run(userId, game.platform, game.externalId)
      if (game.psnPlayId) exclude.run(userId, game.platform, game.psnPlayId)
      // Play history and trophy exports can use unrelated IDs for the same title.
      if (game.platform === 'PSN' && game.externalId) exclude.run(userId, 'PSN', 'title:' + titleKey(game.title))
      remove.run(userId, game.id)
    }
    removeFromTiers(db, userId, ids)
    removeFromLists(db, userId, ids)
    removeFromPlan(db, userId, ids)
    db.prepare('DELETE FROM avatars WHERE user_id = ? AND game_id IN (SELECT value FROM json_each(?))')
      .run(userId, JSON.stringify([...ids]))
  }

  function withSelection(userId: string, ids: Set<string>, apply: (userId: string, games: Game[]) => void) {
    return db.transaction(() => {
      const games: Game[] = []
      for (const id of ids) {
        const row = find.get(userId, id)
        if (!row) return false
        games.push(readGame(row))
      }
      apply(userId, games)
      return true
    })
  }

  app.get('/api/games/cleanup', requireUser, async (_req, res) => {
    const userId = res.locals.user.id
    const index = await load.times()
    const keep = protectedGames(db, userId)
    const candidates = list(userId).filter(game => !keep.has(game.id) && rarelyPlayed(game, index))
    res.json({ ids: candidates.map(game => game.id) })
  })

  app.post('/api/games/visibility', requireUser, (req, res) => {
    const { data } = visibilityUpdate.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Select up to 20,000 games and a visibility setting.' })
      return
    }
    const userId = res.locals.user.id
    const changed = withSelection(userId, new Set(data.ids), (owner, games) => {
      for (const game of games) {
        const updated = changeGameVisibility(game, data.hidden)
        upsert.run(owner, game.id, JSON.stringify(updated))
      }
    })
    if (!changed) {
      res.status(404).json({ error: 'One or more games were not found.' })
      return
    }
    res.json({ plan: readPlan(db, userId, list(userId)), avatar: avatarFor(db, userId) })
  })

  app.post('/api/games/delete', requireUser, (req, res) => {
    const { data } = selection.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Select between 1 and 20,000 games.' })
      return
    }
    if (!withSelection(res.locals.user.id, new Set(data.ids), removeGames)) {
      res.status(404).json({ error: 'One or more games were not found.' })
      return
    }
    res.sendStatus(204)
  })

  app.delete('/api/games/:id', requireUser, (req, res) => {
    if (!withSelection(res.locals.user.id, new Set([String(req.params.id)]), removeGames)) {
      res.status(404).json({ error: 'Game not found.' })
      return
    }
    res.sendStatus(204)
  })

  const profiles = db.prepare('SELECT platform, profile FROM import_profiles WHERE user_id = ? AND profile IS NOT NULL')
  const disconnect = db.prepare('DELETE FROM import_profiles WHERE user_id = ? AND platform = ?')
  // Keep game IDs for time estimates, deduplication and future import exclusions.
  const detach = db.prepare(`
    UPDATE games SET game = json_set(game, '$.detached', json('true'))
    WHERE user_id = ? AND json_extract(game, '$.platform') = ?
      AND json_extract(game, '$.externalId') IS NOT NULL
  `)
  // A disconnect or newer sync invalidates the request while it waits for the provider.
  const startSync = db.prepare(`
    INSERT INTO import_profiles (user_id, platform, sync_id) VALUES (?, ?, ?)
    ON CONFLICT (user_id, platform) DO UPDATE SET sync_id = excluded.sync_id
  `)
  const saveProfile = db.prepare(`
    UPDATE import_profiles SET profile = ?, synced_at = ?, attempted_at = ?
    WHERE user_id = ? AND platform = ? AND sync_id = ? RETURNING user_id
  `)

  app.get('/api/import', requireUser, (_req, res) => {
    const rows = profiles.all(res.locals.user.id)
    res.json({
      Steam: Boolean(process.env.STEAM_API_KEY?.trim()),
      PSN: Boolean(process.env.PSN_NPSSO?.trim()),
      profiles: Object.fromEntries(rows.map(row => [row.platform, row.profile])),
      sync: progress.status(res.locals.user.id),
    })
  })

  app.delete('/api/import/:platform', requireUser, (req, res) => {
    const { data } = importPlatform.safeParse(req.params.platform)
    if (!data) {
      res.status(400).json({ error: 'Select Steam or PSN.' })
      return
    }
    const userId = res.locals.user.id
    db.transaction(() => {
      disconnect.run(userId, data)
      if (req.query.removeGames === '1') {
        const attached = list(userId).filter(game => game.platform === data && game.externalId && !game.detached)
        removeGames(userId, attached)
      } else {
        detach.run(userId, data)
      }
    })
    res.sendStatus(204)
  })

  app.post('/api/import', requireUser, limit, async (req, res) => {
    const { data } = importInput.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Select a platform and provide a profile or JSON file.' })
      return
    }
    const { platform, profile, data: file } = data
    const userId = res.locals.user.id
    const syncId = randomUUID()
    if (profile) startSync.run(userId, platform, syncId)
    let items: ImportedGame[]
    try {
      if (profile) items = await progress.load({userId, platform, profile, syncId}, 'import')
      else items = platform === 'PSN' ? parsePsn(file) : parseSteam(file)
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Import failed.' })
      return
    }
    if (items.length > 20_000 || items.some(item =>
      item.title.length > 256 || item.externalId.length > 128 || item.minutes > 100_000_000
    )) {
      res.status(400).json({ error: 'This library exceeds the import limits.' })
      return
    }

    const index = data.archive ? await load.times() : undefined
    const result = db.transaction(() => {
      const now = Date.now()
      if (profile && !saveProfile.get(profile.split(/[?#]/, 1)[0], now, now, userId, platform, syncId)) return
      const removed = removedIds(userId, platform)
      const incoming = items.filter(({ externalId, psnPlayId, title }) => {
        if (platform === 'PSN' && removed.has('title:' + titleKey(title))) return false
        if (!removed.has(externalId) && (!psnPlayId || !removed.has(psnPlayId))) return true
        // A later combined PSN import can reveal the other ID for a removed game.
        if (psnPlayId && !removed.has(psnPlayId)) exclude.run(userId, platform, psnPlayId)
        if (!removed.has(externalId)) exclude.run(userId, platform, externalId)
        return false
      })
      let added = 0
      let archived = 0
      let skipped = items.length - incoming.length
      const games = gamesFor(userId, platform)
      const imported = indexImports(platform, games, incoming)
      const wished = lookup(readWishlist(db, userId))
      const archivedTitles = new Set(games.filter(game => game.hidden).map(game => titleKey(game.title)))
      const manual = new Map(games.filter(game => !game.externalId).map(game => [titleKey(game.title), game]))
      for (const item of incoming) {
        const key = titleKey(item.title)
        const previous = imported.get(item.externalId) ?? (item.psnPlayId ? imported.get(item.psnPlayId) : undefined)
          ?? manual.get(key)
        if (previous?.hidden || (!previous && archivedTitles.has(key))) {
          skipped++
          continue
        }
        let game = mergeGame(platform, item, previous)
        if (!previous) {
          if (wished(game)) game.kept = true
          if (data.archive && rarelyPlayed(game, index)) {
            game = changeGameVisibility(game, true)
            archived++
          } else added++
        } else if (!previous.externalId) {
          game.kept = true
          manual.delete(key)
        }
        save(userId, game, previous)
        if (game.externalId) imported.set(game.externalId, game)
        if (game.psnPlayId) imported.set(game.psnPlayId, game)
      }
      return { added, archived, updated: items.length - added - archived - skipped, skipped }
    })
    if (!result) {
      res.status(409).json({ error: 'This sync is no longer active.' })
      return
    }
    res.json({ games: list(userId), sync: progress.status(userId), ...result })
  })

  return progress.syncNext
}
