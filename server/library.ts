import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Express } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { catalog } from '../catalog.ts'
import { platforms, statuses, type Game, type ImportedGame } from '../shared.ts'
import { requireUser } from './auth.ts'
import { fetchPsn, parsePsn, psnMatches } from './psn.ts'
import { fetchSteam, parseSteam } from './steam.ts'

function validCover(value: string) {
  if (!value || catalog.some(game => game.cover === value)) return true
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    /\.(steamstatic\.com|playstation\.com|playstation\.net|sonyentertainmentnetwork\.com)$/.test(url.hostname)
}

const gameInput = z.strictObject({
  title: z.string().trim().min(1).max(256),
  cover: z.string().max(2048).refine(validCover),
  platform: z.enum(platforms),
  status: z.enum(statuses),
  minutes: z.int().min(0).max(100_000_000),
  hours: z.number().positive().max(100_000).nullable(),
  genre: z.string().trim().max(100),
  notes: z.string().max(10_000),
  favorite: z.boolean(),
})
const gamePatch = gameInput.partial()
const importInput = z.strictObject({
  platform: z.enum(['Steam', 'PSN']),
  profile: z.string().trim().min(1).max(500).optional(),
  data: z.unknown().optional(),
}).refine(input => (input.profile === undefined) !== (input.data === undefined))

type ImportInput = z.infer<typeof importInput>

function titleKey(title: string) {
  return title.replace(/[®™]/g, '').trim().toLowerCase()
}

function mergeGame(platform: ImportInput['platform'], item: ImportedGame, previous?: Game): Game {
  const entry = platform === 'Steam'
    ? catalog.find(game => String(game.appId) === item.externalId)
    : catalog.find(game => titleKey(game.title) === titleKey(item.title))
  const playHistoryOnly = item.psnPlayId === item.externalId
  const completed = item.total && item.total === item.earned
  const recent = item.lastPlayed && item.lastPlayed > Date.now() - 30 * 86_400_000
  return {
    id: randomUUID(),
    createdAt: Date.now(),
    title: item.title,
    platform,
    status: completed ? 'Completed' : recent ? 'Playing' : 'Backlog',
    favorite: false,
    notes: '',
    ...previous,
    externalId: playHistoryOnly ? previous?.externalId ?? item.externalId : item.externalId,
    psnPlayId: item.psnPlayId ?? previous?.psnPlayId,
    psnPlatform: item.psnPlatform ?? previous?.psnPlatform,
    hours: previous?.hours ?? entry?.hours ?? null,
    genre: previous?.genre || entry?.genre || '',
    cover: previous?.cover || entry?.cover || item.cover,
    minutes: Math.max(item.minutes, previous?.minutes ?? 0),
    earned: item.earned ?? previous?.earned,
    total: item.total ?? previous?.total,
    lastPlayed: item.lastPlayed ?? previous?.lastPlayed,
  }
}

export function registerLibrary(app: Express, db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS games (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      game TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS games_by_provider
      ON games(user_id, json_extract(game, '$.platform'), json_extract(game, '$.externalId'));
  `)
  const select = db.prepare('SELECT game FROM games WHERE user_id = ? ORDER BY rowid DESC')
  const find = db.prepare('SELECT game FROM games WHERE user_id = ? AND id = ?')
  const remove = db.prepare('DELETE FROM games WHERE user_id = ? AND id = ?')
  const upsert = db.prepare(`
    INSERT INTO games (user_id, id, game) VALUES (?, ?, ?)
    ON CONFLICT (user_id, id) DO UPDATE SET game = excluded.game
  `)

  function list(userId: string): Game[] {
    return select.all(userId).map(row => JSON.parse(row.game as string))
  }

  function save(userId: string, game: Game) {
    upsert.run(userId, game.id, JSON.stringify(game))
  }

  app.get('/api/games', requireUser, (_req, res) => {
    res.json({ games: list(res.locals.user.id) })
  })

  app.post('/api/games', requireUser, (req, res) => {
    const { data } = gameInput.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Check the game details and try again.' })
      return
    }
    const game = { ...data, id: randomUUID(), createdAt: Date.now() }
    save(res.locals.user.id, game)
    res.status(201).json({ game })
  })

  app.patch('/api/games/:id', requireUser, (req, res) => {
    const userId = res.locals.user.id
    const row = find.get(userId, String(req.params.id))
    if (!row) {
      res.status(404).json({ error: 'Game not found.' })
      return
    }
    const previous: Game = JSON.parse(row.game as string)
    const { data } = gamePatch.safeParse(req.body)
    if (!data || !Object.keys(data).length) {
      res.status(400).json({ error: 'Check the game details and try again.' })
      return
    }
    if (previous.externalId && data.platform && data.platform !== previous.platform) {
      res.status(400).json({ error: 'Imported games must stay on their original platform.' })
      return
    }
    const game = { ...previous, ...data }
    save(userId, game)
    res.json({ game })
  })

  app.delete('/api/games/:id', requireUser, (req, res) => {
    if (!remove.run(res.locals.user.id, String(req.params.id)).changes) {
      res.status(404).json({ error: 'Game not found.' })
      return
    }
    res.sendStatus(204)
  })

  app.get('/api/import', requireUser, (_req, res) => {
    res.json({
      Steam: Boolean(process.env.STEAM_API_KEY?.trim()),
      PSN: Boolean(process.env.PSN_NPSSO?.trim()),
    })
  })

  async function loadImport({ platform, profile, data }: ImportInput, userId: string) {
    if (platform === 'PSN') return profile ? fetchPsn(profile) : parsePsn(data)
    if (!profile) return parseSteam(data)
    const knownAppIds = new Set<string>()
    for (const game of list(userId)) {
      if (game.platform === 'Steam' && game.externalId && game.total != null) knownAppIds.add(game.externalId)
    }
    return fetchSteam(profile, knownAppIds)
  }

  const limit = rateLimit({
    limit: 6,
    windowMs: 10 * 60 * 1000,
    keyGenerator: (_req, res) => res.locals.user.id,
    skip: req => !req.body?.profile,
    legacyHeaders: false,
    standardHeaders: 'draft-8',
    message: { error: 'Too many sync requests. Try again in 10 minutes.' },
  })

  app.post('/api/import', requireUser, limit, async (req, res) => {
    const { data } = importInput.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Select a platform and provide a profile or JSON file.' })
      return
    }
    const { platform } = data
    const userId = res.locals.user.id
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

    let added = 0
    db.exec('BEGIN IMMEDIATE')
    try {
      const games = list(userId).filter(game => game.platform === platform)
      const imported = new Map<string, Game>()
      const matches = platform === 'PSN' ? psnMatches(games, items) : undefined
      for (const game of games) {
        if (game.externalId) imported.set(game.externalId, game)
        if (game.psnPlayId) imported.set(game.psnPlayId, game)
      }
      const manual = new Map(games.filter(game => !game.externalId).map(game => [titleKey(game.title), game]))
      for (const item of items) {
        const key = titleKey(item.title)
        const previous = imported.get(item.externalId) ?? (item.psnPlayId ? imported.get(item.psnPlayId) : undefined)
          ?? matches?.get(item.externalId) ?? manual.get(key)
        const game = mergeGame(platform, item, previous)
        save(userId, game)
        if (!previous) added++
        else if (!previous.externalId) manual.delete(key)
        imported.set(item.externalId, game)
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    res.json({ games: list(userId), added, updated: items.length - added })
  })
}
