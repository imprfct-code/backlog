import { randomUUID } from 'node:crypto'
import type { Express } from 'express'
import { z } from 'zod'
import { catalog, catalogId, validCover } from '../catalog.ts'
import { applyGameChanges, platforms, resolveStatus, statuses, type Game, type ImportedGame, type Review } from '../shared.ts'
import { sameGame } from '../wishlist.ts'
import type { Database } from './database.ts'
import { limitRequests } from './limits.ts'
import { requireUser } from './auth.ts'
import { avatarFor } from './avatars.ts'
import { appendGame, readLists, removeFromLists } from './lists.ts'
import { readPlan, removeFromPlan } from './plan.ts'
import { fetchPsn, parsePsn, psnMatches } from './psn.ts'
import { fetchSteam, parseSteam } from './steam.ts'
import { removeFromTiers } from './tiers.ts'
import { removeOwnedWish } from './wishlist.ts'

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
}).refine(data => data.addMinutes === undefined || data.minutes === undefined)
const selection = z.strictObject({
  ids: z.array(z.string().min(1).max(128)).min(1).max(20_000),
})
const statusUpdate = selection.extend({
  status: z.enum([...statuses, 'auto']),
})
const visibilityUpdate = selection.extend({ hidden: z.boolean() })
const importPlatform = z.enum(['Steam', 'PSN'])
const importInput = z.strictObject({
  platform: importPlatform,
  profile: z.string().trim().min(1).max(500).optional(),
  data: z.unknown().optional(),
}).refine(input => (input.profile === undefined) !== (input.data === undefined))

type ImportInput = z.infer<typeof importInput>

function updateReview(review?: Review | null, previous?: Review | null) {
  if (review === undefined) return previous
  if (review === null) return null
  if (previous && previous.text === review.text && previous.rating === review.rating &&
    previous.isPublic === review.isPublic) return previous
  return { ...review, updatedAt: Date.now() }
}

function titleKey(title: string) {
  return title.replace(/[®™]/g, '').trim().toLowerCase()
}

function updatedAchievements(item: ImportedGame, previous?: Game) {
  const earned = item.earned ?? previous?.earned
  const total = item.total ?? previous?.total
  if (total !== undefined && (earned ?? 0) > total) return
  if (previous?.earned === undefined && previous?.total === undefined) return { earned, total }

  if (item.lastPlayed && previous.lastPlayed) {
    if (item.lastPlayed < previous.lastPlayed) return
    if (item.lastPlayed > previous.lastPlayed && item.earned !== undefined && item.total) return { earned, total }
  }
  // Trophy-only exports have no play date. Only a newer, complete snapshot can lower a count.
  if ((earned ?? 0) < (previous.earned ?? 0) || (total ?? 0) < (previous.total ?? 0)) return
  return { earned, total }
}

function mergeGame(platform: ImportInput['platform'], item: ImportedGame, previous?: Game): Game {
  const entry = platform === 'Steam'
    ? catalog.find(game => String(game.appId) === item.externalId)
    : catalog.find(game => titleKey(game.title) === titleKey(item.title))
  const playHistoryOnly = item.psnPlayId === item.externalId
  return resolveStatus({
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
    minutes: Math.max(item.minutes, previous?.minutes ?? 0),
    ...updatedAchievements(item, previous),
    lastPlayed: Math.max(item.lastPlayed ?? 0, previous?.lastPlayed ?? 0) || undefined,
  })
}

export function registerLibrary(app: Express, db: Database) {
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
    CREATE VIEW IF NOT EXISTS visible_games AS
      SELECT rowid AS game_rowid, * FROM games WHERE json_extract(game, '$.hidden') IS NOT 1;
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
      PRIMARY KEY (user_id, platform)
    );
  `)
  const select = db.prepare('SELECT game FROM games WHERE user_id = ? ORDER BY rowid DESC')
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

  function duplicateMessage(userId: string, game: Game) {
    for (const row of platformGames.iterate(userId, game.platform)) {
      const existing = readGame(row)
      if (existing.id === game.id || !sameGame(existing, game)) continue
      return existing.hidden ? 'Restore this game from Hidden games first.'
        : 'This game is already in your library on ' + game.platform + '.'
    }
  }

  function save(userId: string, game: Game) {
    upsert.run(userId, game.id, JSON.stringify(game))
    removeOwnedWish(db, userId, game)
  }

  const feed = db.prepare(`
    SELECT json_extract(game, '$.title') AS title,
           json_extract(game, '$.cover') AS cover,
           json_extract(game, '$.platform') AS platform,
           users.name AS author,
           json_extract(game, '$.review.text') AS text,
           json_extract(game, '$.review.rating') AS rating,
           json_extract(game, '$.review.updatedAt') AS updatedAt
    FROM visible_games JOIN users ON users.id = visible_games.user_id
    WHERE json_extract(game, '$.review.isPublic') = 1
    ORDER BY updatedAt DESC, game_rowid DESC
    LIMIT 50
  `)

  app.get('/api/feed', (_req, res) => {
    res.json({ reviews: feed.all() })
  })

  app.get('/api/games', requireUser, (_req, res) => {
    const userId = res.locals.user.id
    const games = list(userId)
    const hidden = exclusions.all(userId, 'Catalog').map(row => Number(row.external_id))
    const tier = db.prepare('SELECT share_id FROM tier_shares WHERE user_id = ?').get(userId)
    res.json({ games, hidden, lists: readLists(db, userId), plan: readPlan(db, userId, games), shareId: tier?.share_id ?? null })
  })

  app.post('/api/games', requireUser, (req, res) => {
    const { data } = createGame.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Check the game details and try again.' })
      return
    }
    const userId = res.locals.user.id
    const {listId, ...details} = data
    const game = resolveStatus({
      ...details,
      review: updateReview(data.review),
      statusMode: data.statusMode ?? 'manual',
      id: randomUUID(),
      createdAt: Date.now(),
    })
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
        const updated = resolveStatus(status === 'auto'
          ? { ...game, statusMode: 'auto' }
          : { ...game, status, statusMode: 'manual' })
        save(userId, updated)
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
      save(userId, game)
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

  app.post('/api/games/visibility', requireUser, (req, res) => {
    const { data } = visibilityUpdate.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Select up to 20,000 games and a visibility setting.' })
      return
    }
    const userId = res.locals.user.id
    const changed = withSelection(userId, new Set(data.ids), (owner, games) => {
      for (const game of games) upsert.run(owner, game.id, JSON.stringify({ ...game, hidden: data.hidden || undefined }))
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
    UPDATE import_profiles SET profile = ? WHERE user_id = ? AND platform = ? AND sync_id = ? RETURNING user_id
  `)

  app.get('/api/import', requireUser, (_req, res) => {
    const rows = profiles.all(res.locals.user.id)
    res.json({
      Steam: Boolean(process.env.STEAM_API_KEY?.trim()),
      PSN: Boolean(process.env.PSN_NPSSO?.trim()),
      profiles: Object.fromEntries(rows.map(row => [row.platform, row.profile])),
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

  async function loadImport({ platform, profile, data }: ImportInput, userId: string) {
    if (platform === 'PSN') return profile ? fetchPsn(profile) : parsePsn(data)
    if (!profile) return parseSteam(data)
    const knownAppIds = new Set<string>()
    const hiddenAppIds = new Set<string>()
    for (const game of list(userId)) {
      if (game.platform !== 'Steam' || !game.externalId) continue
      if (game.hidden) hiddenAppIds.add(game.externalId)
      else if (game.total != null) knownAppIds.add(game.externalId)
    }
    return fetchSteam(profile, knownAppIds, hiddenAppIds)
  }

  const limit = limitRequests(db, 'sync', {
    limit: 6,
    windowMs: 10 * 60 * 1000,
    keyGenerator: (_req, res) => res.locals.user.id,
    skip: req => !req.body?.profile,
    message: 'Too many sync requests. Try again in 10 minutes.',
  })

  app.post('/api/import', requireUser, limit, async (req, res) => {
    const { data } = importInput.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Select a platform and provide a profile or JSON file.' })
      return
    }
    const { platform, profile } = data
    const userId = res.locals.user.id
    const syncId = profile ? randomUUID() : null
    if (syncId) startSync.run(userId, platform, syncId)
    let items: ImportedGame[]
    try {
      items = await loadImport(data, userId)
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

    const result = db.transaction(() => {
      if (profile && !saveProfile.get(profile.split(/[?#]/, 1)[0], userId, platform, syncId)) return
      const removed = new Set(exclusions.all(userId, platform).map(row => row.external_id))
      const incoming = items.filter(({ externalId, psnPlayId }) => {
        if (!removed.has(externalId) && (!psnPlayId || !removed.has(psnPlayId))) return true
        // A later combined PSN import can reveal the other ID for a removed game.
        if (psnPlayId && !removed.has(psnPlayId)) exclude.run(userId, platform, psnPlayId)
        if (!removed.has(externalId)) exclude.run(userId, platform, externalId)
        return false
      })
      let added = 0
      let skipped = items.length - incoming.length
      const games = list(userId).filter(game => game.platform === platform)
      const imported = new Map<string, Game>()
      const matches = platform === 'PSN' ? psnMatches(games, incoming) : undefined
      for (const game of games) {
        if (game.externalId) imported.set(game.externalId, game)
        if (game.psnPlayId) imported.set(game.psnPlayId, game)
      }
      const manual = new Map(games.filter(game => !game.externalId).map(game => [titleKey(game.title), game]))
      for (const item of incoming) {
        const key = titleKey(item.title)
        const previous = imported.get(item.externalId) ?? (item.psnPlayId ? imported.get(item.psnPlayId) : undefined)
          ?? matches?.get(item.externalId) ?? manual.get(key)
        if (previous?.hidden) {
          skipped++
          continue
        }
        const game = mergeGame(platform, item, previous)
        save(userId, game)
        if (!previous) added++
        else if (!previous.externalId) manual.delete(key)
        imported.set(item.externalId, game)
      }
      return { added, updated: items.length - added - skipped, skipped }
    })
    if (!result) {
      res.status(409).json({ error: 'This sync is no longer active.' })
      return
    }
    res.json({ games: list(userId), ...result })
  })
}
