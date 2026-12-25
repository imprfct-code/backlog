import type { DatabaseSync } from 'node:sqlite'
import type { Express } from 'express'
import { z } from 'zod'
import type { TierRow } from '../shared.ts'
import { requireUser } from './auth.ts'

const tierRow = z.strictObject({
  label: z.string().trim().min(1).max(32),
  ids: z.array(z.string().min(1).max(128)).max(20_000),
})
const tierList = z.strictObject({
  rows: z.array(tierRow).max(12),
}).refine(({ rows }) => {
  const ids = rows.flatMap(row => row.ids)
  return ids.length <= 20_000 && new Set(ids).size === ids.length
})

export function registerTiers(app: Express, db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tier_lists (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      rows TEXT NOT NULL
    )
  `)
  const read = db.prepare('SELECT rows FROM tier_lists WHERE user_id = ?')
  const save = db.prepare(`
    INSERT INTO tier_lists (user_id, rows) VALUES (?, ?)
    ON CONFLICT (user_id) DO UPDATE SET rows = excluded.rows
  `)
  const games = db.prepare('SELECT id FROM games WHERE user_id = ?')

  function libraryRows(userId: string, rows: TierRow[]) {
    const library = new Set(games.all(userId).map(game => game.id))
    return rows.map(({ label, ids }) => ({ label, ids: ids.filter(id => library.has(id)) }))
  }

  app.get('/api/tiers', requireUser, (_req, res) => {
    const userId = res.locals.user.id
    const list = read.get(userId)
    res.json({ rows: list ? libraryRows(userId, JSON.parse(list.rows as string)) : [] })
  })

  app.put('/api/tiers', requireUser, (req, res) => {
    const { data } = tierList.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Check the tier labels and use each game only once.' })
      return
    }
    const userId = res.locals.user.id
    const rows = libraryRows(userId, data.rows)
    save.run(userId, JSON.stringify(rows))
    res.json({ rows })
  })
}
