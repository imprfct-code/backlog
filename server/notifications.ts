import type { Express } from 'express'
import { z } from 'zod'
import { requireUser } from './auth.ts'
import type { Database } from './database.ts'

const pageSize = 30
const mark = z.union([
  z.strictObject({id: z.int().positive()}),
  z.strictObject({through: z.int().positive()}),
])

export function registerNotifications(app: Express, db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      game_id TEXT,
      actor_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      wish_title TEXT,
      body TEXT,
      created_at INTEGER NOT NULL,
      seen INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id, game_id) REFERENCES games(user_id, id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS inbox ON events(user_id, id DESC);
    CREATE INDEX IF NOT EXISTS unread_events ON events(user_id) WHERE seen = 0;
    CREATE INDEX IF NOT EXISTS review_events ON events(game_id, kind, id DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS one_like ON events(game_id, actor_id) WHERE kind = 'like';
  `)

  const visible = `
    FROM events e
    LEFT JOIN visible_games g ON g.user_id = e.user_id AND g.id = e.game_id
    WHERE e.user_id = ? AND e.actor_id IS NOT e.user_id
      AND (e.game_id IS NULL OR json_extract(g.game, '$.review.isPublic') = 1)
  `
  const unread = db.prepare('SELECT count(*) AS unread ' + visible + ' AND e.seen = 0')
  const list = db.prepare(`
    SELECT e.id, e.kind, e.created_at AS createdAt, e.body, e.seen, e.game_id AS gameId,
           (SELECT name FROM users WHERE id = e.actor_id) AS actor,
           coalesce(e.wish_title, json_extract(g.game, '$.title')) AS title
    ${visible} AND e.id < ? ORDER BY e.id DESC LIMIT ?
  `)
  const read = db.prepare('UPDATE events SET seen = 1 WHERE user_id = ? AND id = ?')
  const readAll = db.prepare('UPDATE events SET seen = 1 WHERE user_id = ? AND id <= ? AND seen = 0')

  app.get('/api/notifications', requireUser, (req, res) => {
    const user = res.locals.user.id
    const count = unread.get(user)?.unread
    if (req.query.count === '1') {
      res.json({unread: count})
      return
    }
    const before = z.coerce.number().int().positive().safeParse(req.query.before).data ?? Number.MAX_SAFE_INTEGER
    const rows = list.all(user, before, pageSize + 1)
    const items = rows.slice(0, pageSize).map(row => ({...row, seen: !!row.seen}))
    res.json({items, unread: count, more: rows.length > pageSize})
  })

  app.post('/api/notifications/read', requireUser, (req, res) => {
    const {data} = mark.safeParse(req.body)
    if (!data) {
      res.status(400).json({error: 'Choose a notification.'})
      return
    }
    const user = res.locals.user.id
    if ('id' in data) read.run(user, data.id)
    else readAll.run(user, data.through)
    res.json({unread: unread.get(user)?.unread})
  })
}
