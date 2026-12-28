import { randomUUID } from 'node:crypto'
import type { Express } from 'express'
import { z } from 'zod'
import { gameOfYear, privateYear, yearGames, type YearSettings } from '../year.ts'
import type { Game } from '../shared.ts'
import { requireUser } from './auth.ts'
import type { Database } from './database.ts'

const change = z.union([
  z.strictObject({goal: z.int().min(1).max(9999).nullable()}),
  z.strictObject({pick: z.string().trim().min(1).max(256).nullable()}),
  z.strictObject({shared: z.boolean()}),
])
const yearInput = z.coerce.number().int().min(1970).refine(year => year <= new Date().getUTCFullYear() + 1)

export function registerYears(app: Express, db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS year_settings (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      year INTEGER NOT NULL,
      goal INTEGER,
      pick TEXT,
      share_id TEXT UNIQUE,
      PRIMARY KEY (user_id, year)
    )
  `)
  const read = db.prepare('SELECT goal, pick, share_id AS shareId FROM year_settings WHERE user_id = ? AND year = ?')
  const save = db.prepare(`
    INSERT INTO year_settings (user_id, year, goal, pick, share_id) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (user_id, year) DO UPDATE SET goal = excluded.goal, pick = excluded.pick, share_id = excluded.share_id
  `)
  function settings(userId: string, year: number) {
    return (read.get(userId, year) as YearSettings | undefined) ?? privateYear
  }

  app.route('/api/years/:year').all(requireUser, (req, res, next) => {
    const {data} = yearInput.safeParse(req.params.year)
    if (!data) return res.status(400).json({error: 'Choose a valid year.'})
    res.locals.year = data
    next()
  }).put((req, res) => {
    const {data} = change.safeParse(req.body)
    if (!data) return res.status(400).json({error: 'Check your year settings.'})
    const {user, year} = res.locals
    const upcoming = year > new Date().getUTCFullYear()
    if (upcoming && 'pick' in data) return res.status(400).json({error: 'This year has not started yet.'})
    const updated = db.transaction(() => {
      const current = settings(user.id, year)
      if (upcoming && 'shared' in data && data.shared && !current.goal) return
      const next = 'shared' in data
        ? {...current, shareId: data.shared ? current.shareId ?? randomUUID() : null}
        : {...current, ...data}
      if (upcoming && !next.goal) next.shareId = null
      save.run(user.id, year, next.goal, next.pick, next.shareId)
      return next
    })
    if (!updated) return res.status(400).json({error: 'Set a goal before sharing your challenge.'})
    res.json(updated)
  }).get((_req, res) => {
    res.json(settings(res.locals.user.id, res.locals.year))
  })

  const lookup = db.prepare(`
    SELECT username, user_id, year, goal, pick,
      EXISTS (SELECT 1 FROM profiles WHERE user_id = users.id)
      OR EXISTS (SELECT 1 FROM tier_shares WHERE user_id = users.id)
      OR EXISTS (SELECT 1 FROM visible_games WHERE user_id = users.id AND json_extract(game, '$.review.isPublic') = 1)
      AS published
    FROM year_settings
    JOIN users ON users.id = user_id WHERE share_id = ?
  `)
  const visible = db.prepare('SELECT game FROM visible_games WHERE user_id = ? ORDER BY game_rowid DESC')
  function* library(userId: string): Generator<Game> {
    for (const item of visible.iterate(userId)) yield JSON.parse(item.game as string)
  }
  app.get('/api/public/years/:id', (req, res) => {
    const row = lookup.get(req.params.id)
    if (!row) return res.status(404).json({error: 'This recap is private or no longer available.'})
    const {username, year, goal} = row
    const games = yearGames(library(row.user_id as string), Number(year))
    const pick = gameOfYear(games, row.pick as string | null)?.title ?? null
    res.json({username, published: !!row.published, year, goal, pick, games})
  })
}
