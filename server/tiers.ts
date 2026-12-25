import { randomUUID } from 'node:crypto'
import type { Express } from 'express'
import { z } from 'zod'
import { usernamePattern, withoutGames, type TierRow } from '../shared.ts'
import type { Database } from './database.ts'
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

export function removeFromTiers(db: Database, userId: string, ids: Set<string>) {
  const list = db.prepare('SELECT rows FROM tier_lists WHERE user_id = ?').get(userId)
  if (!list) return
  const rows = withoutGames(JSON.parse(list.rows as string), ids)
  db.prepare('UPDATE tier_lists SET rows = ? WHERE user_id = ?').run(JSON.stringify(rows), userId)
}

export function registerTiers(app: Express, db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tier_lists (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      rows TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tier_shares (
      user_id TEXT PRIMARY KEY REFERENCES tier_lists(user_id) ON DELETE CASCADE,
      share_id TEXT NOT NULL UNIQUE
    );
  `)
  const read = db.prepare(`
    SELECT rows, share_id AS shareId FROM tier_lists
    LEFT JOIN tier_shares USING (user_id) WHERE user_id = ?
  `)
  const save = db.prepare(`
    INSERT INTO tier_lists (user_id, rows) VALUES (?, ?)
    ON CONFLICT (user_id) DO UPDATE SET rows = excluded.rows
  `)
  const ownedGames = db.prepare('SELECT id FROM games WHERE user_id = ?')
  const visibleGames = db.prepare('SELECT id FROM visible_games WHERE user_id = ?')
  const publish = db.prepare('INSERT INTO tier_shares (user_id, share_id) VALUES (?, ?)')
  const revoke = db.prepare('DELETE FROM tier_shares WHERE user_id = ?')
  const shared = `
    SELECT users.name AS author, tier_lists.user_id, tier_lists.rows
    FROM tier_shares JOIN tier_lists USING (user_id)
    JOIN users ON users.id = tier_lists.user_id
  `
  const byShareId = db.prepare(shared + ' WHERE share_id = ?')
  const byUsername = db.prepare(shared + ' WHERE users.username = ? COLLATE NOCASE')
  const rankedGames = db.prepare(`
    SELECT id, json_extract(game, '$.title') AS title,
           json_extract(game, '$.cover') AS cover,
           json_extract(game, '$.platform') AS platform
    FROM visible_games WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))
  `)

  function libraryRows(userId: string, rows: TierRow[], games = ownedGames) {
    const library = new Set(games.all(userId).map(game => game.id))
    return rows.map(({ label, ids }) => ({ label, ids: ids.filter(id => library.has(id)) }))
  }

  function savedList(userId: string, games = ownedGames) {
    const list = read.get(userId)
    const rows = list ? libraryRows(userId, JSON.parse(list.rows as string), games) : []
    return { rows, shareId: typeof list?.shareId === 'string' ? list.shareId : null }
  }

  app.get('/api/tiers', requireUser, (_req, res) => {
    res.json(savedList(res.locals.user.id))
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

  app.post('/api/tiers/share', requireUser, (_req, res) => {
    const userId = res.locals.user.id
    const list = savedList(userId, visibleGames)
    if (!list.rows.some(row => row.ids.length)) {
      res.status(400).json({ error: 'Rank at least one game before sharing.' })
      return
    }
    const shareId = list.shareId ?? randomUUID()
    if (!list.shareId) publish.run(userId, shareId)
    res.json({ shareId })
  })

  app.delete('/api/tiers/share', requireUser, (_req, res) => {
    revoke.run(res.locals.user.id)
    res.sendStatus(204)
  })

  app.get('/api/public/tiers/:id', (req, res) => {
    const id = req.params.id.toLowerCase()
    const list = usernamePattern.test(id) ? byUsername.get(id) : byShareId.get(id)
    if (!list) {
      res.status(404).json({ error: 'This tier list is unavailable.' })
      return
    }
    const rows: TierRow[] = JSON.parse(list.rows as string)
    const ids = rows.flatMap(row => row.ids)
    const ranked = rankedGames.all(list.user_id as string, JSON.stringify(ids))
    const byId = new Map(ranked.map(({ id, ...game }) => [id, game]))
    res.json({
      author: list.author,
      rows: rows.map(({ label, ids }) => ({
        label,
        games: ids.map(id => byId.get(id)).filter(Boolean),
      })),
    })
  })
}
