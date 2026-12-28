import { randomUUID } from 'node:crypto'
import type { Express } from 'express'
import { z } from 'zod'
import { scenes } from '../profile.ts'
import type { Database } from './database.ts'
import { requireUser } from './auth.ts'
import { decodeImage } from './avatars.ts'

const backgroundInput = z.union([
  z.strictObject({ preset: z.enum(scenes.map(scene => scene.id)) }),
  z.strictObject({ image: z.string() }),
])
const maxBytes = 2 * 1024 * 1024

export function registerBackground(app: Express, db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS backgrounds (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      preset TEXT,
      revision TEXT,
      image BLOB
    )
  `)
  const read = db.prepare('SELECT preset, revision FROM backgrounds WHERE user_id = ?')
  const save = db.prepare('INSERT OR REPLACE INTO backgrounds (user_id, preset, revision, image) VALUES (?, ?, ?, ?)')

  function current(userId: string) {
    const row = read.get(userId)
    return row?.revision ? '/api/background/' + row.revision : row?.preset ?? null
  }

  app.get('/api/background', requireUser, (_req, res) => {
    res.json({ background: current(res.locals.user.id) })
  })

  app.get('/api/background/:revision', requireUser, (req, res) => {
    const row = db.prepare('SELECT image FROM backgrounds WHERE user_id = ? AND revision = ?')
      .get(res.locals.user.id, String(req.params.revision))
    if (!row) {
      res.status(404).json({ error: 'Background not found.' })
      return
    }
    res.set('Cache-Control', 'private, no-store')
    res.set('X-Content-Type-Options', 'nosniff')
    res.type('image/jpeg').send(Buffer.from(row.image as Uint8Array))
  })

  app.put('/api/background', requireUser, (req, res) => {
    const { data } = backgroundInput.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Choose a background preset or a JPEG image.' })
      return
    }
    const userId = res.locals.user.id
    if ('preset' in data) {
      save.run(userId, data.preset, null, null)
    } else {
      const image = decodeImage(data.image, maxBytes)
      if (!image) {
        res.status(400).json({ error: 'Choose a JPEG image up to 2 MB.' })
        return
      }
      save.run(userId, null, randomUUID(), image)
    }
    res.json({ background: current(userId) })
  })

  app.delete('/api/background', requireUser, (_req, res) => {
    db.prepare('DELETE FROM backgrounds WHERE user_id = ?').run(res.locals.user.id)
    res.json({ background: null })
  })
}
