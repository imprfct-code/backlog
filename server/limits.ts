import { hash } from 'node:crypto'
import { rateLimit, type Options, type Store } from 'express-rate-limit'
import type { Database } from './database.ts'

type Limit = { windowMs: number; limit: number; message: string } & Partial<Pick<Options, 'keyGenerator' | 'skip' | 'standardHeaders'>>

// Durable Objects can leave memory before a rate limit expires.
export function limitRequests(db: Database, scope: string, options: Limit) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rate_limits (
      id TEXT PRIMARY KEY,
      hits INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS rate_limits_expiry ON rate_limits(expires_at);
  `)
  const expired = db.prepare('DELETE FROM rate_limits WHERE expires_at <= ?')
  const lookup = db.prepare('SELECT hits, expires_at FROM rate_limits WHERE id = ?')
  const start = db.prepare('INSERT INTO rate_limits (id, hits, expires_at) VALUES (?, 1, ?)')
  const increment = db.prepare('UPDATE rate_limits SET hits = hits + 1 WHERE id = ?')
  const decrement = db.prepare('UPDATE rate_limits SET hits = max(0, hits - 1) WHERE id = ?')
  const reset = db.prepare('DELETE FROM rate_limits WHERE id = ?')
  const id = (key: string) => hash('sha256', scope + ':' + key)
  const store: Store = {
    prefix: scope,
    increment(key) {
      const now = Date.now()
      const client = id(key)
      expired.run(now)
      const row = lookup.get(client)
      const totalHits = Number(row?.hits ?? 0) + 1
      const expires = Number(row?.expires_at ?? now + options.windowMs)
      if (!row) start.run(client, expires)
      else if (totalHits <= options.limit) increment.run(client)
      return { totalHits, resetTime: new Date(expires) }
    },
    decrement(key) { decrement.run(id(key)) },
    resetKey(key) { reset.run(id(key)) },
  }
  return rateLimit({
    ...options,
    store,
    message: { error: options.message },
    legacyHeaders: false,
    standardHeaders: options.standardHeaders ?? 'draft-8',
  })
}
