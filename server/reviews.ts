import type { Express, RequestHandler } from 'express'
import { z } from 'zod'
import { requireUser } from './auth.ts'
import type { Database } from './database.ts'
import { limitRequests } from './limits.ts'

const message = z.object({text: z.string().trim().min(1).max(1000)})

export function registerReviews(app: Express, db: Database) {
  db.exec("CREATE INDEX IF NOT EXISTS public_review_id ON games(id) WHERE json_extract(game, '$.review.isPublic') = 1")
  const reviews = `
    SELECT g.id, json_extract(game, '$.title') AS title,
           json_extract(game, '$.cover') AS cover,
           json_extract(game, '$.platform') AS platform,
           users.name AS author, users.username,
           json_extract(game, '$.review.text') AS text,
           json_extract(game, '$.review.rating') AS rating,
           json_extract(game, '$.review.updatedAt') AS updatedAt,
           users.id = ?1 AS mine,
           (SELECT count(*) FROM events WHERE game_id = g.id AND kind = 'like') AS likes,
           (SELECT count(*) FROM events WHERE game_id = g.id AND kind = 'comment') AS comments,
           EXISTS (SELECT 1 FROM events WHERE game_id = g.id AND kind = 'like' AND actor_id = ?1) AS liked
    FROM visible_games g JOIN users ON users.id = g.user_id
    WHERE json_extract(game, '$.review.isPublic') = 1`
  const recent = ' ORDER BY updatedAt DESC, game_rowid DESC'
  const feed = db.prepare(reviews + recent + ' LIMIT 50')
  const byPlayer = db.prepare(reviews + ' AND users.id = ?2' + recent)
  const find = db.prepare(reviews + ' AND g.id = ?2')
  const owner = db.prepare(`
    SELECT user_id FROM visible_games WHERE id = ? AND json_extract(game, '$.review.isPublic') = 1
  `)
  const comments = db.prepare(`
    SELECT e.id, e.body AS text, e.created_at AS createdAt, users.name AS author, users.username,
           ?1 IN (e.actor_id, e.user_id) AS canDelete
    FROM events e JOIN users ON users.id = e.actor_id
    WHERE e.game_id = ?2 AND e.kind = 'comment' AND e.id < ?3 ORDER BY e.id DESC LIMIT 30
  `)
  const insert = db.prepare(`
    INSERT OR IGNORE INTO events (user_id, game_id, actor_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?)
  `)
  const unlike = db.prepare("DELETE FROM events WHERE game_id = ? AND actor_id = ? AND kind = 'like'")
  const remove = db.prepare(`
    DELETE FROM events WHERE game_id = ? AND id = ? AND kind = 'comment' AND ? IN (actor_id, user_id) RETURNING id
  `)
  const limit = limitRequests(db, 'review-actions', {
    limit: 30, windowMs: 60_000, keyGenerator: (_req, res) => res.locals.user.id,
    message: 'Too many requests. Try again in a minute.',
  })

  function present(row: Record<string, unknown>, viewer: string | null) {
    return {...row, liked: !!row.liked, mine: !!row.mine, signedIn: !!viewer}
  }

  app.get('/api/feed', (_req, res) => {
    const viewer = res.locals.user?.id ?? null
    res.json({reviews: feed.all(viewer).map(row => present(row, viewer))})
  })

  const thread: RequestHandler = (req, res) => {
    const viewer = res.locals.user?.id ?? null
    const id = String(req.params.id)
    const review = find.get(viewer, id)
    if (!review) {
      res.status(404).json({error: 'This review is no longer public.'})
      return
    }
    const before = z.coerce.number().int().positive().safeParse(req.query.before).data ?? Number.MAX_SAFE_INTEGER
    const rows = comments.all(viewer, id, before).map(row => ({...row, canDelete: !!row.canDelete}))
    res.json({review: present(review, viewer), comments: rows})
  }
  app.get('/api/reviews/:id', thread)

  const access: RequestHandler = (req, res, next) => {
    const author = owner.get(String(req.params.id))
    if (!author) {
      res.status(404).json({error: 'This review is no longer public.'})
      return
    }
    res.locals.author = author.user_id
    next()
  }
  const like: RequestHandler = (req, res) => {
    const viewer = res.locals.user.id
    const id = String(req.params.id)
    if (viewer === res.locals.author) {
      res.status(400).json({error: 'You cannot like your own review.'})
      return
    }
    if (req.method === 'PUT') insert.run(res.locals.author, id, viewer, 'like', null, Date.now())
    else unlike.run(id, viewer)
    res.json(present(find.get(viewer, id)!, viewer))
  }
  app.put('/api/reviews/:id/like', requireUser, limit, access, like)
  app.delete('/api/reviews/:id/like', requireUser, limit, access, like)
  app.post('/api/reviews/:id/comments', requireUser, limit, access, (req, res, next) => {
    const {data} = message.safeParse(req.body)
    if (!data) {
      res.status(400).json({error: 'Write a comment of up to 1,000 characters.'})
      return
    }
    insert.run(res.locals.author, String(req.params.id), res.locals.user.id, 'comment', data.text, Date.now())
    next()
  }, thread)
  app.delete('/api/reviews/:id/comments/:comment', requireUser, limit, access, (req, res) => {
    if (!remove.get(String(req.params.id), String(req.params.comment), res.locals.user.id)) {
      res.status(404).json({error: 'Comment not found.'})
      return
    }
    res.sendStatus(204)
  })

  return (user: string, viewer: string | null) => byPlayer.all(viewer, user).map(row => present(row, viewer))
}
