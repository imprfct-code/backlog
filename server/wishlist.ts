import type { DatabaseSync, StatementSync } from 'node:sqlite'
import type { Express, RequestHandler } from 'express'
import { z } from 'zod'
import { validCover } from '../catalog.ts'
import type { Game } from '../shared.ts'
import { sameGame, wishKeys, type Wish } from '../wishlist.ts'
import { requireUser } from './auth.ts'

const wishInput = z.object({
  title: z.string().trim().min(1).max(256),
  cover: z.string().max(2048).refine(validCover),
  appId: z.int().positive().max(4_294_967_295).optional(),
  genre: z.string().trim().max(100).optional(),
  release: z.string().trim().max(100).optional(),
})

const removals = new WeakMap<DatabaseSync, StatementSync>()

export function removeOwnedWish(db: DatabaseSync, userId: string, game: Game) {
  removals.get(db)?.run({ userId, ...wishKeys(game) })
}

export function registerWishlist(app: Express, db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS wishlist (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      app_id INTEGER,
      title_key TEXT NOT NULL,
      cover TEXT,
      wish TEXT NOT NULL,
      UNIQUE (user_id, app_id)
    );
    CREATE INDEX IF NOT EXISTS wishlist_by_title ON wishlist(user_id, title_key);
    CREATE INDEX IF NOT EXISTS wishlist_by_cover ON wishlist(user_id, cover);
  `)
  const select = db.prepare('SELECT wish FROM wishlist WHERE user_id = ? ORDER BY rowid DESC')
  const owned = db.prepare('SELECT game FROM games WHERE user_id = ?')
  const add = db.prepare(`
    INSERT INTO wishlist (user_id, app_id, title_key, cover, wish)
    VALUES ($userId, $appId, $titleKey, $cover, $wish)
  `)
  // Separate index lookups keep a bulk import from scanning every wish per game.
  const remove = db.prepare(`
    DELETE FROM wishlist WHERE rowid IN (
      SELECT rowid FROM wishlist WHERE user_id = $userId AND app_id = $appId
      UNION ALL
      SELECT rowid FROM wishlist WHERE user_id = $userId AND title_key = $titleKey
      UNION ALL
      SELECT rowid FROM wishlist WHERE user_id = $userId AND cover = $cover
    ) AND ($appId IS NULL OR app_id IS NULL OR app_id = $appId)
  `)
  removals.set(db, remove)

  function list(userId: string): Wish[] {
    return select.all(userId).map(row => JSON.parse(row.wish as string))
  }

  app.get('/api/wishlist', requireUser, (_req, res) => {
    res.json({ wishlist: list(res.locals.user.id) })
  })

  const update: RequestHandler = (req, res) => {
    const { data } = wishInput.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Check the game details and try again.' })
      return
    }
    const userId = res.locals.user.id
    const keys = { userId, ...wishKeys(data) }
    if (req.method === 'DELETE') {
      remove.run(keys)
      res.json({ wishlist: list(userId) })
      return
    }

    for (const row of owned.iterate(userId)) {
      if (sameGame(data, JSON.parse(row.game as string))) {
        res.status(409).json({ error: 'This game is already in your library.' })
        return
      }
    }
    const wishlist = list(userId)
    if (!wishlist.some(item => sameGame(data, item))) {
      add.run({ ...keys, wish: JSON.stringify(data) })
      wishlist.unshift(data)
    }
    res.json({ wishlist })
  }
  app.post('/api/wishlist', requireUser, update)
  app.delete('/api/wishlist', requireUser, update)
}
