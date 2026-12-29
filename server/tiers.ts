import { randomUUID } from 'node:crypto'
import type { Express } from 'express'
import { z } from 'zod'
import { validCover } from '../catalog.ts'
import { usernamePattern, withoutGames } from '../shared.ts'
import { customGameLimit, tierKey, uniqueRows, type CustomGame, type TierBoard } from '../tiers.ts'
import type { Database } from './database.ts'
import { requireUser } from './auth.ts'

const tierRow = z.strictObject({
  label: z.string().trim().min(1).max(32),
  ids: z.array(z.string().min(1).max(128)).max(20_000),
})
const tierList = z.strictObject({
  rows: z.array(tierRow).max(12),
  hidden: z.array(z.string().min(1).max(1024)).max(20_000).optional(),
  custom: z.array(z.strictObject({
    id: z.string().startsWith('custom-').max(128),
    title: z.string().trim().min(1).max(256),
    cover: z.string().max(2048).refine(validCover),
  })).max(customGameLimit).optional(),
}).refine(({ rows, custom = [] }) => {
  const ids = rows.flatMap(row => row.ids)
  return ids.length <= 20_000 && new Set(ids).size === ids.length &&
    new Set(custom.map(game => game.id)).size === custom.length &&
    new Set(custom.map(game => tierKey(game.title))).size === custom.length
})

export function removeFromTiers(db: Database, userId: string, ids: Set<string>) {
  const list = db.prepare('SELECT rows FROM tier_lists WHERE user_id = ?').get(userId)
  if (!list) return
  const rows = withoutGames(JSON.parse(list.rows as string), ids)
  db.prepare('UPDATE tier_lists SET rows = ? WHERE user_id = ?').run(JSON.stringify(rows), userId)
}

function board(list?: Record<string, unknown>): TierBoard {
  if (!list) return {rows: [], custom: [], hidden: []}
  return {
    rows: JSON.parse(list.rows as string),
    custom: JSON.parse(list.custom as string),
    hidden: JSON.parse(list.hidden as string),
  }
}

export function readTiers(db: Database, userId: string) {
  const list = db.prepare(`
    SELECT rows, custom, hidden, share_id AS shareId FROM tier_lists
    LEFT JOIN tier_shares USING (user_id) WHERE user_id = ?
  `).get(userId)
  return {board: board(list), shareId: typeof list?.shareId === 'string' ? list.shareId : null}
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
  if (!db.prepare('PRAGMA table_info(tier_lists)').all().some(column => column.name === 'custom')) {
    db.transaction(() => {
      db.exec("ALTER TABLE tier_lists ADD COLUMN custom TEXT NOT NULL DEFAULT '[]'")
      db.exec("ALTER TABLE tier_lists ADD COLUMN hidden TEXT NOT NULL DEFAULT '[]'")
    })
  }
  const save = db.prepare(`
    INSERT INTO tier_lists (user_id, rows, custom, hidden) VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET rows = excluded.rows, custom = excluded.custom, hidden = excluded.hidden
  `)
  const publish = db.prepare('INSERT INTO tier_shares (user_id, share_id) VALUES (?, ?)')
  const revoke = db.prepare('DELETE FROM tier_shares WHERE user_id = ?')
  const shared = `
    SELECT users.name AS author, users.username, tier_lists.user_id, tier_lists.rows, tier_lists.custom, tier_lists.hidden
    FROM tier_shares JOIN tier_lists USING (user_id)
    JOIN users ON users.id = tier_lists.user_id
  `
  const byShareId = db.prepare(shared + ' WHERE share_id = ?')
  const byUsername = db.prepare(shared + ' WHERE users.username = ? COLLATE NOCASE')
  const rankedGames = db.prepare(`
    SELECT id, json_extract(game, '$.title') AS title,
           json_extract(game, '$.cover') AS cover,
           json_extract(game, '$.platform') AS platform,
           json_extract(game, '$.hidden') AS hidden
    FROM games WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))
  `)

  function rankings(userId: string, {rows, custom, hidden}: TierBoard, publicOnly = false) {
    const ids = rows.flatMap(row => row.ids)
    const games = rankedGames.all(userId, JSON.stringify(ids)) as (CustomGame & {platform: string, hidden: number})[]
    const entries = [...games.filter(game => !publicOnly || !game.hidden), ...custom]
    return { rows: uniqueRows(rows, entries, hidden), entries }
  }

  function savedList(userId: string, publicOnly = false) {
    const {board: data, shareId} = readTiers(db, userId)
    const { rows } = rankings(userId, data, publicOnly)
    return { ...data, rows, shareId }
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
    const previous = data.custom && data.hidden ? board() : readTiers(db, userId).board
    const {custom = previous.custom, hidden = previous.hidden} = data
    const { rows } = rankings(userId, {rows: data.rows, custom, hidden})
    save.run(userId, JSON.stringify(rows), JSON.stringify(custom), JSON.stringify(hidden))
    res.json({ rows })
  })

  app.post('/api/tiers/share', requireUser, (_req, res) => {
    const userId = res.locals.user.id
    const list = savedList(userId, true)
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

  function publicRows(list: Record<string, unknown>) {
    const {rows, entries} = rankings(list.user_id as string, board(list), true)
    const byId = new Map(entries.map(game => [game.id, {
      title: game.title, cover: game.cover, platform: 'platform' in game && typeof game.platform === 'string' ? game.platform : null,
    }]))
    return rows.map(({label, ids}) => ({label, games: ids.map(id => byId.get(id)).filter(game => game !== undefined)}))
  }

  app.get('/api/public/tiers/:id', (req, res) => {
    const id = req.params.id.toLowerCase()
    const list = usernamePattern.test(id) ? byUsername.get(id) : byShareId.get(id)
    if (!list) {
      res.status(404).json({ error: 'This tier list is unavailable.' })
      return
    }
    res.json({author: list.author, username: list.username, rows: publicRows(list)})
  })

  return function topTier(username: string) {
    const list = byUsername.get(username)
    const row = list && publicRows(list).find(row => row.games.length)
    if (row) return {label: row.label, games: row.games.slice(0, 4)}
  }
}
