import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Express, RequestHandler } from 'express'
import { z } from 'zod'
import { characters } from '../avatars.ts'
import { validCover } from '../catalog.ts'

const avatarInput = z.union([
  z.strictObject({ image: z.string() }),
  z.strictObject({ preset: z.enum(characters.map(character => character.id)) }),
  z.strictObject({ gameId: z.string().min(1).max(128) }),
])
const prefix = 'data:image/jpeg;base64,'

export function decodeImage(value: string, maxBytes = 256 * 1024) {
  if (!value.startsWith(prefix)) return null
  const encoded = value.slice(prefix.length)
  if (encoded.length > 4 * Math.ceil(maxBytes / 3)) return null
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length < 6 || bytes.length > maxBytes || bytes.toString('base64') !== encoded) return null
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null
  if (bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return null
  return bytes
}

function gameCover(db: DatabaseSync, userId: string, gameId: string) {
  const row = db.prepare("SELECT json_extract(game, '$.cover') AS cover FROM games WHERE user_id = ? AND id = ?")
    .get(userId, gameId)
  const cover = row?.cover
  if (typeof cover !== 'string' || !cover || !validCover(cover) || /\.svgz?(?:[?#]|$)/i.test(cover)) return null
  return cover
}

export function avatarFor(db: DatabaseSync, userId: string) {
  const row = db.prepare('SELECT revision, preset, game_id FROM avatars WHERE user_id = ?').get(userId)
  if (!row) return null
  if (row.game_id) return gameCover(db, userId, row.game_id as string)
  if (row.preset) return '/avatars/' + row.preset + '.svg'
  return '/api/avatar/' + row.revision
}

export function registerAvatars(app: Express, db: DatabaseSync, requireUser: RequestHandler) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS avatars (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      revision TEXT,
      preset TEXT,
      game_id TEXT,
      image BLOB
    )
  `)

  app.get('/api/avatar/:revision', requireUser, (req, res) => {
    const row = db.prepare('SELECT image FROM avatars WHERE user_id = ? AND revision = ?')
      .get(res.locals.user.id, String(req.params.revision))
    if (!row) {
      res.status(404).json({ error: 'Avatar not found.' })
      return
    }
    res.set('Cache-Control', 'private, no-store')
    res.set('X-Content-Type-Options', 'nosniff')
    res.type('image/jpeg').send(Buffer.from(row.image as Uint8Array))
  })

  app.put('/api/avatar', requireUser, (req, res) => {
    const { data } = avatarInput.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Choose a preset, game cover or JPEG image.' })
      return
    }
    const userId = res.locals.user.id
    const image = 'image' in data ? decodeImage(data.image) : null
    const preset = 'preset' in data ? data.preset : null
    const gameId = 'gameId' in data ? data.gameId : null
    if ('image' in data && !image) {
      res.status(400).json({ error: 'Choose a JPEG image up to 256 KB.' })
      return
    }
    if (gameId && !gameCover(db, userId, gameId)) {
      res.status(400).json({ error: 'Choose a game with a cover from your library.' })
      return
    }
    db.prepare('INSERT OR REPLACE INTO avatars (user_id, revision, preset, game_id, image) VALUES (?, ?, ?, ?, ?)')
      .run(userId, image ? randomUUID() : null, preset, gameId, image)
    res.json({ avatar: avatarFor(db, userId) })
  })

  app.delete('/api/avatar', requireUser, (_req, res) => {
    db.prepare('DELETE FROM avatars WHERE user_id = ?').run(res.locals.user.id)
    res.json({ avatar: null })
  })
}
