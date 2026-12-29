import type { Express, RequestHandler } from 'express'
import { z } from 'zod'
import { validCover } from '../catalog.ts'
import { platforms, type Game } from '../shared.ts'
import { sameGame, wishKeys, type Wish } from '../wishlist.ts'
import type { Database, Statement } from './database.ts'
import { requireUser } from './auth.ts'

export const wishInput = z.object({
  title: z.string().trim().min(1).max(256),
  cover: z.string().max(2048).refine(validCover),
  appId: z.int().positive().max(4_294_967_295).optional(),
  psnId: z.string().regex(/^[\w-]{1,128}$/).optional(),
  platform: z.enum(platforms).optional(),
  genre: z.string().trim().max(100).optional(),
  release: z.string().trim().max(100).optional(),
})

const removals = new WeakMap<Database, Statement>()

export function removeOwnedWish(db: Database, userId: string, game: Game) {
  const { appId, titleKey, cover } = wishKeys(game)
  removals.get(db)?.run(userId, appId, titleKey, cover)
}

export function readWishlist(db: Database, userId: string): Wish[] {
  return db.prepare('SELECT wish FROM wishlist WHERE user_id = ? ORDER BY rowid DESC')
    .all(userId).map(row => JSON.parse(row.wish as string))
}

export function registerWishlist(app: Express, db: Database) {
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
  const owned = db.prepare('SELECT game FROM games WHERE user_id = ?')
  const add = db.prepare(`
    INSERT INTO wishlist (user_id, app_id, title_key, cover, wish)
    VALUES (?, ?, ?, ?, ?)
  `)
  // Separate index lookups keep a bulk import from scanning every wish per game.
  const remove = db.prepare(`
    DELETE FROM wishlist WHERE rowid IN (
      SELECT rowid FROM wishlist WHERE user_id = ?1 AND app_id = ?2
      UNION ALL
      SELECT rowid FROM wishlist WHERE user_id = ?1 AND title_key = ?3
      UNION ALL
      SELECT rowid FROM wishlist WHERE user_id = ?1 AND cover = ?4
    ) AND (?2 IS NULL OR app_id IS NULL OR app_id = ?2)
  `)
  removals.set(db, remove)

  app.get('/api/wishlist', requireUser, (_req, res) => {
    res.json({ wishlist: readWishlist(db, res.locals.user.id) })
  })

  const update: RequestHandler = (req, res) => {
    const { data } = wishInput.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Check the game details and try again.' })
      return
    }
    const userId = res.locals.user.id
    const { appId, titleKey, cover } = wishKeys(data)
    if (req.method === 'DELETE') {
      remove.run(userId, appId, titleKey, cover)
      res.json({ wishlist: readWishlist(db, userId) })
      return
    }

    for (const row of owned.iterate(userId)) {
      const game: Game = JSON.parse(row.game as string)
      if (sameGame(data, game)) {
        res.status(409).json({ error: game.hidden ? 'Restore this game from Archive first.' : 'This game is already in your library.' })
        return
      }
    }
    const wishlist = readWishlist(db, userId)
    if (!wishlist.some(item => sameGame(data, item))) {
      add.run(userId, appId, titleKey, cover, JSON.stringify(data))
      wishlist.unshift(data)
    }
    res.json({ wishlist })
  }
  app.post('/api/wishlist', requireUser, update)
  app.delete('/api/wishlist', requireUser, update)
}
