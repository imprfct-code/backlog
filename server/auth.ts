import { hash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Express, Request, RequestHandler, Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { usernamePattern, type User } from '../shared.ts'
import { avatarFor, registerAvatars } from './avatars.ts'

const name = z.string().trim().min(1).max(50)
const email = z.string().trim().toLowerCase().max(254).pipe(z.email())
const password = z.string().min(10).max(256)
const currentPassword = z.string().min(1).max(256)
const registration = z.strictObject({ name, email, password })
const login = z.strictObject({ email, password: currentPassword })
const update = registration.partial().extend({
  username: z.string().trim().toLowerCase().regex(usernamePattern).optional(),
  currentPassword: currentPassword.optional(),
})
const deletion = z.strictObject({ currentPassword })
const sessionDuration = 30 * 24 * 60 * 60 * 1000

function availableUsername(db: DatabaseSync, name: string) {
  const slug = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-').slice(0, 30).replace(/^[-_]+|[-_]+$/g, '')
  const base = slug.length >= 3 ? slug : 'player'
  const taken = db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE')
  let candidate = base
  while (taken.get(candidate)) candidate = base.slice(0, 21) + '-' + randomUUID().slice(0, 8)
  return candidate
}

function migrateUsernames(db: DatabaseSync) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const columns = db.prepare('PRAGMA table_info(users)').all()
    if (!columns.some(column => column.name === 'username')) {
      db.exec('ALTER TABLE users ADD COLUMN username TEXT COLLATE NOCASE')
    }
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_by_username ON users(username COLLATE NOCASE)')
    const missing = db.prepare('SELECT id, name FROM users WHERE username IS NULL ORDER BY rowid').all()
    const assign = db.prepare('UPDATE users SET username = ? WHERE id = ?')
    for (const user of missing) assign.run(availableUsername(db, user.name as string), user.id)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
  const options = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }
  return new Promise<string>((resolve, reject) => {
    scrypt(password, salt, 32, options, (error, key) => {
      if (error) reject(error)
      else resolve(salt + ':' + key.toString('hex'))
    })
  })
}

async function matchesPassword(password: string, stored?: string) {
  const candidate = await hashPassword(password, stored?.split(':')[0])
  return !!stored && timingSafeEqual(Buffer.from(candidate), Buffer.from(stored))
}

function sessionCookie(req: Request) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)
  const secure = req.secure || !local || process.env.APP_ORIGIN?.startsWith('https://') === true
  const name = secure ? '__Host-backlog_session' : 'backlog_session'
  const options = { httpOnly: true, sameSite: 'lax' as const, secure, path: '/' }
  return { name, options }
}

function sessionId(req: Request) {
  const prefix = sessionCookie(req).name + '='
  const cookie = req.headers.cookie?.split(/;\s*/).find(value => value.startsWith(prefix))
  return cookie ? hash('sha256', cookie.slice(prefix.length)) : null
}

export const requireUser: RequestHandler = (_req, res, next) => {
  if (!res.locals.user) {
    res.status(401).json({ error: 'Sign in to continue.' })
    return
  }
  next()
}

export function registerAuth(app: Express, db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT NOT NULL COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions(user_id);
  `)

  migrateUsernames(db)

  const limit = rateLimit({
    limit: 20,
    windowMs: 10 * 60 * 1000,
    legacyHeaders: false,
    standardHeaders: 'draft-8',
    message: { error: 'Too many attempts. Please try again in 10 minutes.' },
  })
  const lookup = db.prepare(`
    SELECT users.id, name, username, email FROM users JOIN sessions ON sessions.user_id = users.id
    WHERE sessions.id = ? AND expires_at > ?
  `)

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const id = sessionId(req)
    res.locals.user = id ? lookup.get(id, Date.now()) ?? null : null
    next()
  })

  registerAvatars(app, db, requireUser)

  function sendUser(res: Response, user: User | null) {
    res.json({ user: user && { ...user, avatar: avatarFor(db, user.id) } })
  }

  function signIn(req: Request, res: Response, user: User) {
    const cookie = sessionCookie(req)
    const token = randomBytes(32).toString('hex')
    db.prepare('DELETE FROM sessions WHERE id = ? OR expires_at <= ?').run(sessionId(req), Date.now())
    db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
      .run(hash('sha256', token), user.id, Date.now() + sessionDuration)
    res.cookie(cookie.name, token, { ...cookie.options, maxAge: sessionDuration })
    sendUser(res, user)
  }

  function signOut(req: Request, res: Response) {
    const cookie = sessionCookie(req)
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId(req))
    res.clearCookie(cookie.name, cookie.options)
    res.json({ user: null })
  }

  app.get('/api/session', (_req, res) => {
    sendUser(res, res.locals.user)
  })

  app.post('/api/register', limit, async (req, res) => {
    const { data } = registration.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Enter a name, a valid email and a password of 10 to 256 characters.' })
      return
    }

    const digest = await hashPassword(data.password)
    const user = { id: randomUUID(), name: data.name, username: availableUsername(db, data.name), email: data.email }
    const result = db.prepare(`
      INSERT OR IGNORE INTO users (id, name, username, email, password_hash) VALUES (?, ?, ?, ?, ?)
    `).run(user.id, user.name, user.username, user.email, digest)
    if (!result.changes) {
      res.status(409).json({ error: 'That email is already in use.' })
      return
    }
    signIn(req, res, user)
  })

  app.post('/api/login', limit, async (req, res) => {
    const { data } = login.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Enter a valid email and password.' })
      return
    }

    const row = db.prepare('SELECT password_hash FROM users WHERE email = ?').get(data.email)
    const digest = row?.password_hash as string | undefined
    const valid = await matchesPassword(data.password, digest)
    const user = valid && digest && db
      .prepare('SELECT id, name, username, email FROM users WHERE email = ? AND password_hash = ?')
      .get(data.email, digest) as User | undefined
    if (!user) {
      res.status(401).json({ error: 'Incorrect email or password.' })
      return
    }
    signIn(req, res, user)
  })

  app.post('/api/logout', signOut)

  async function confirmPassword(user: User, password?: string) {
    if (!password) return false
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id)
    return matchesPassword(password, row?.password_hash as string | undefined)
  }

  // Another request can revoke the session while scrypt is running.
  function stillSignedIn(req: Request, res: Response) {
    if (lookup.get(sessionId(req), Date.now())) return true
    res.status(401).json({ error: 'Sign in again to continue.' })
    return false
  }

  app.patch('/api/account', requireUser, limit, async (req, res) => {
    const { data, error } = update.safeParse(req.body)
    if (error?.issues.some(issue => issue.path[0] === 'username')) {
      res.status(400).json({ error: 'Use 3 to 30 letters, numbers, underscores or hyphens for your username.' })
      return
    }
    if (!data || !(data.name || data.username || data.email || data.password)) {
      res.status(400).json({ error: 'Check your account details and try again.' })
      return
    }

    const user: User = res.locals.user
    const sensitive = !!data.password || (!!data.email && data.email !== user.email)
    if (sensitive && !(await confirmPassword(user, data.currentPassword))) {
      res.status(403).json({ error: 'Enter your current password to confirm the change.' })
      return
    }

    const digest = data.password ? await hashPassword(data.password) : null
    if (!stillSignedIn(req, res)) return
    const updated = db.prepare(`
      UPDATE OR IGNORE users SET name = coalesce(?, name), username = coalesce(?, username),
      email = coalesce(?, email), password_hash = coalesce(?, password_hash)
      WHERE id = ? RETURNING id, name, username, email
    `).get(data.name ?? null, data.username ?? null, data.email ?? null, digest, user.id) as User | undefined
    if (!updated) {
      const taken = data.username && db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE AND id <> ?')
        .get(data.username, user.id)
      res.status(409).json({ error: taken ? 'That username is already in use.' : 'That email is already in use.' })
      return
    }
    if (sensitive) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id)
      signIn(req, res, updated)
    } else {
      sendUser(res, updated)
    }
  })

  app.delete('/api/account', requireUser, limit, async (req, res) => {
    const { data } = deletion.safeParse(req.body)
    const user: User = res.locals.user
    if (!(await confirmPassword(user, data?.currentPassword))) {
      res.status(403).json({ error: 'Enter your current password to delete your account.' })
      return
    }
    if (!stillSignedIn(req, res)) return
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id)
    signOut(req, res)
  })
}
