import { randomUUID } from 'node:crypto'
import { raw, type Express } from 'express'
import { maxMediaBytes, profileMediaBytes } from '../profile.ts'
import { requireUser } from './auth.ts'
import type { Database } from './database.ts'
import { limitRequests } from './limits.ts'

function imageType(bytes: Buffer) {
  if (bytes.length < 20) return
  const signature = bytes.toString('ascii', 0, 6)
  if (signature === 'GIF89a' || signature === 'GIF87a') {
    const width = bytes.readUInt16LE(6)
    const height = bytes.readUInt16LE(8)
    if (width && height && width * height <= 16_000_000 && bytes.at(-1) === 0x3b) return 'image/gif'
  }
  if (bytes.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'image/png'
  if (bytes.toString('hex', 0, 3) === 'ffd8ff' && bytes.readUInt16BE(bytes.length - 2) === 0xffd9) return 'image/jpeg'
  if (signature.startsWith('RIFF') && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
}

// Split files across rows to stay under the Durable Object SQLite row limit.
const chunkSize = 512 * 1024

export function registerProfileMedia(app: Express, db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profile_media (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      part INTEGER NOT NULL,
      type TEXT NOT NULL,
      bytes BLOB NOT NULL,
      expires INTEGER,
      PRIMARY KEY (user_id, id, part)
    );
    CREATE INDEX IF NOT EXISTS media_expiry ON profile_media(expires) WHERE expires IS NOT NULL
  `)
  const uploadLimit = limitRequests(db, 'profile-media', {
    limit: 48, windowMs: 60_000, keyGenerator: (_req, res) => res.locals.user.id,
    message: 'Too many uploads. Try again in a minute.',
  })
  const insert = db.prepare('INSERT INTO profile_media (user_id, id, part, type, bytes, expires) VALUES (?, ?, ?, ?, ?, ?)')
  const pending = db.prepare('SELECT sum(length(bytes)) AS size FROM profile_media WHERE user_id = ? AND expires IS NOT NULL')
  const expired = db.prepare('DELETE FROM profile_media WHERE expires <= ?')
  app.post('/api/profile/media', requireUser, uploadLimit, raw({type: 'image/*', limit: maxMediaBytes}), (req, res) => {
    const bytes = req.body
    const type = Buffer.isBuffer(bytes) && imageType(bytes)
    if (!type || !req.is(type)) {
      res.status(400).json({error: 'Choose a valid GIF, PNG, JPEG or WebP image.'})
      return
    }
    const userId = res.locals.user.id
    expired.run(Date.now())
    if (Number(pending.get(userId)?.size) + bytes.length > profileMediaBytes * 2) {
      res.status(413).json({error: 'Too many pending uploads. Try again in 15 minutes.'})
      return
    }
    const id = randomUUID()
    const expires = Date.now() + 15 * 60_000
    db.transaction(() => {
      for (let i = 0; i < bytes.length; i += chunkSize) {
        insert.run(userId, id, i / chunkSize, type, bytes.subarray(i, i + chunkSize), expires)
      }
    })
    res.json({id})
  })
  const read = db.prepare(`
    SELECT type, bytes FROM profile_media JOIN users ON users.id = profile_media.user_id
    WHERE username = ? AND profile_media.id = ? AND expires IS NULL ORDER BY part
  `)
  app.get('/api/public/profiles/:username/media/:id', (req, res) => {
    const rows = read.all(String(req.params.username), String(req.params.id))
    if (!rows.length) {
      res.sendStatus(404)
      return
    }
    res.type(String(rows[0].type)).set('X-Content-Type-Options', 'nosniff')
    res.send(Buffer.concat(rows.map(row => Buffer.from(row.bytes as Uint8Array))))
  })

  const selected = db.prepare(`
    SELECT count(DISTINCT id) AS count, sum(length(bytes)) AS size FROM profile_media
    WHERE user_id = ? AND id IN (SELECT value FROM json_each(?)) AND (expires IS NULL OR expires > ?)
  `)
  const discard = db.prepare('DELETE FROM profile_media WHERE user_id = ? AND expires IS NULL AND id NOT IN (SELECT value FROM json_each(?))')
  const publish = db.prepare('UPDATE profile_media SET expires = NULL WHERE user_id = ? AND expires IS NOT NULL AND id IN (SELECT value FROM json_each(?))')
  return {
    validate(userId: string, ids: string[]) {
      if (!ids.length) return
      const row = selected.get(userId, JSON.stringify(ids), Date.now())
      if (row?.count !== ids.length) return 'An image is no longer available. Upload it again.'
      if (Number(row.size) > profileMediaBytes) return 'Keep profile images and GIFs under 24 MB in total.'
    },
    save(userId: string, ids: string[]) {
      const list = JSON.stringify(ids)
      discard.run(userId, list)
      publish.run(userId, list)
    },
  }
}
