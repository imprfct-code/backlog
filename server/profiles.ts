import { randomUUID } from 'node:crypto'
import type { Express } from 'express'
import { z } from 'zod'
import {
  blockKinds, blockLimit, defaultProfile, externalLink, highlights, mediaIds, profileSections,
  profileWidgets, psnLink, scenes, steamLink, showcaseLimit, type PlayerProfile, type ProfileSettings,
} from '../profile.ts'
import { registerProfileMedia } from './profileMedia.ts'
import { resolveStatus, usernamePattern, type Game } from '../shared.ts'
import { requireUser } from './auth.ts'
import { avatarFor, avatarInput, decodeImage, setAvatar } from './avatars.ts'
import type { Database } from './database.ts'

const block = z.strictObject({
  id: z.union([z.uuid(), z.enum(blockKinds)]),
  kind: z.enum(blockKinds),
  x: z.int().min(0).max(10),
  width: z.int().min(2).max(12),
  height: z.int().min(84).max(1200).optional(),
  space: z.int().min(0).max(600).optional(),
  surface: z.enum(['glass', 'clear', 'accent']).optional(),
  media: z.uuid().optional(),
  fit: z.enum(['cover', 'contain', 'fill']).optional(),
  text: z.string().max(2000).optional(),
  url: z.string().trim().max(2048).refine(value => !value || externalLink(value)).optional(),
  size: z.enum(['small', 'medium', 'large']).optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
}).refine(item => {
  if (item.x + item.width > 12 || (item.kind === 'Image') !== !!item.media) return false
  if (item.kind === 'Link' && !item.url) return false
  if (['Image', 'Text', 'Link'].includes(item.kind)) return !blockKinds.some(kind => kind === item.id)
  return item.id === item.kind
})

const profileInput = z.strictObject({
  blocks: z.array(block).max(blockLimit).refine(items => {
    const ids = new Set(items.map(item => item.id))
    return ids.size === items.length && ids.has('Profile') && ids.has('Reviews')
  }).optional(),
  wallpaper: z.uuid().optional(),
  name: z.string().trim().min(1).max(50).optional(),
  avatarChoice: avatarInput.nullish(),
  steam: z.string().max(500).refine(value => !value || steamLink(value)).default(''),
  psn: z.string().max(100).refine(value => !value || psnLink(value)).default(''),
  widgets: z.array(z.enum(profileWidgets)).max(profileWidgets.length)
    .refine(items => new Set(items).size === items.length).default([]),
  headline: z.string().trim().max(80),
  bio: z.string().trim().max(600),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  banner: z.enum([...scenes.map(scene => scene.id), 'custom']),
  position: z.int().min(0).max(100),
  image: z.string().optional(),
  showAvatar: z.boolean(),
  showPlaying: z.boolean(),
  showTier: z.boolean(),
  showcaseTitle: z.string().trim().max(50),
  showcase: z.array(z.string().min(1).max(128)).max(showcaseLimit),
  sections: z.array(z.enum(profileSections)).length(profileSections.length),
}).refine(({showcase, sections}) => new Set(showcase).size === showcase.length && new Set(sections).size === sections.length)

export function registerProfiles(app: Express, db: Database, topTier: (username: string) => PlayerProfile['rank']) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      settings TEXT NOT NULL,
      avatar TEXT,
      revision TEXT,
      banner BLOB
    )
  `)
  const media = registerProfileMedia(app, db)
  const reviews = `
    SELECT json_extract(game, '$.title') AS title,
           json_extract(game, '$.cover') AS cover,
           json_extract(game, '$.platform') AS platform,
           users.name AS author, users.username,
           json_extract(game, '$.review.text') AS text,
           json_extract(game, '$.review.rating') AS rating,
           json_extract(game, '$.review.updatedAt') AS updatedAt
    FROM visible_games JOIN users ON users.id = visible_games.user_id
    WHERE json_extract(game, '$.review.isPublic') = 1`
  const recent = ' ORDER BY updatedAt DESC, game_rowid DESC'
  const feed = db.prepare(reviews + recent + ' LIMIT 50')
  const byPlayer = db.prepare(reviews + ' AND users.id = ?' + recent)
  const find = db.prepare(`
    SELECT users.id, users.username, users.name, profiles.settings, profiles.avatar, profiles.revision,
           tier_shares.share_id IS NOT NULL AS hasTier
    FROM users LEFT JOIN profiles ON profiles.user_id = users.id
               LEFT JOIN tier_shares ON tier_shares.user_id = users.id
    WHERE username = ? COLLATE NOCASE
  `)
  const picks = db.prepare(`
    SELECT visible_games.id, json_extract(game, '$.title') AS title, json_extract(game, '$.cover') AS cover,
           json_extract(game, '$.platform') AS platform
    FROM visible_games JOIN json_each(?) AS selected ON visible_games.id = selected.value
    WHERE user_id = ? ORDER BY selected.key
  `)
  const visible = db.prepare('SELECT game FROM visible_games WHERE user_id = ? ORDER BY game_rowid DESC')

  app.get('/api/feed', (_req, res) => {
    res.json({reviews: feed.all()})
  })

  app.get('/api/public/profiles/:username', (req, res) => {
    const username = String(req.params.username).toLowerCase()
    const player = usernamePattern.test(username) && find.get(username)
    const owner = player && player.id === res.locals.user?.id
    const reviews = player ? byPlayer.all(player.id as string) : []
    if (!player || (!owner && !player.settings && !player.hasTier && !reviews.length)) {
      res.status(404).json({error: 'Profile not found.'})
      return
    }
    const userId = player.id as string
    const saved = player.settings && JSON.parse(player.settings as string)
    const settings: ProfileSettings = {...defaultProfile, ...saved}
    if (!saved?.widgets && !settings.showTier) settings.widgets = []
    const showcase = picks.all(JSON.stringify(settings.showcase), userId)
    const needsGames = settings.showPlaying || settings.widgets.some(widget => widget !== 'Top tier')
    const games = needsGames ? visible.all(userId).map(row => resolveStatus(JSON.parse(row.game as string) as Game)) : []
    const playing = settings.showPlaying ? games.filter(game => game.status === 'Playing')
      .map(({title, cover, platform}) => ({title, cover, platform})) : []
    const avatar = player.avatar && player.avatar === avatarFor(db, userId) ? String(player.avatar) : null
    res.json({
      name: player.name, username, hasTier: !!player.hasTier,
      rank: player.hasTier && (owner || settings.widgets.includes('Top tier')) ? topTier(username) : undefined,
      published: !!player.settings || !!player.hasTier || !!reviews.length,
      avatar: avatar?.replace('/api/avatar/', '/api/public/profiles/' + username + '/avatar/'),
      bannerUrl: player.revision ? '/api/public/profiles/' + username + '/banner/' + player.revision : undefined,
      settings: {...settings, showAvatar: !!avatar, showcase: owner ? showcase.map(game => game.id) : []},
      showcase: showcase.map(({title, cover, platform}) => ({title, cover, platform})),
      playing, reviews, highlights: highlights(games, settings.widgets),
    })
  })

  const bannerImage = db.prepare(`
    SELECT banner AS image FROM profiles JOIN users ON users.id = profiles.user_id
    WHERE users.username = ? AND profiles.revision = ?
  `)
  const avatarImage = db.prepare(`
    SELECT image FROM avatars JOIN profiles USING(user_id) JOIN users ON users.id = avatars.user_id
    WHERE users.username = ? AND avatars.revision = ? AND profiles.avatar = '/api/avatar/' || avatars.revision
  `)
  app.get('/api/public/profiles/:username/:kind/:revision', (req, res) => {
    const {username, kind, revision} = req.params
    const read = kind === 'banner' ? bannerImage : kind === 'avatar' ? avatarImage : undefined
    const row = read?.get(String(username), String(revision))
    if (!row?.image) {
      res.sendStatus(404)
      return
    }
    res.type('image/jpeg').send(Buffer.from(row.image as Uint8Array))
  })

  app.put('/api/profile', requireUser, (req, res) => {
    const {data} = profileInput.safeParse(req.body)
    if (!data) {
      res.status(400).json({error: 'Check your profile settings.'})
      return
    }
    const {image, avatarChoice, name, ...settings} = data
    settings.steam = steamLink(settings.steam)
    settings.psn = psnLink(settings.psn)
    const userId = res.locals.user.id
    if (settings.blocks) {
      const kinds = new Set(settings.blocks.map(item => item.kind))
      settings.widgets = profileWidgets.filter(widget => kinds.has(widget))
      settings.showPlaying = kinds.has('Now playing')
      if (!kinds.has('Showcase')) settings.showcase = []
    }
    if (settings.banner !== 'custom') delete settings.wallpaper
    const ids = mediaIds(settings)
    const mediaError = media.validate(userId, ids)
    if (mediaError) {
      res.status(400).json({error: mediaError})
      return
    }
    const custom = settings.banner === 'custom' && !settings.wallpaper
    const bytes = image && custom ? decodeImage(image, 2 * 1024 * 1024) : null
    const existing = db.prepare('SELECT revision FROM profiles WHERE user_id = ?').get(userId)
    if (custom && !bytes && (image !== undefined || !existing?.revision)) {
      res.status(400).json({error: 'Choose a JPEG banner up to 2 MB.'})
      return
    }
    if (picks.all(JSON.stringify(settings.showcase), userId).length !== settings.showcase.length) {
      res.status(400).json({error: 'Choose games from your current library.'})
      return
    }
    const error = db.transaction(() => {
      if (avatarChoice !== undefined) {
        const error = setAvatar(db, userId, avatarChoice)
        if (error) return error
      }
      if (name) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, userId)
      const avatar = settings.showAvatar ? avatarFor(db, userId) : null
      db.prepare(`
        INSERT INTO profiles (user_id, settings, avatar) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET settings = excluded.settings, avatar = excluded.avatar
      `).run(userId, JSON.stringify(settings), avatar)
      media.save(userId, ids)
      if (bytes || !custom) {
        db.prepare('UPDATE profiles SET revision = ?, banner = ? WHERE user_id = ?')
          .run(bytes ? randomUUID() : null, bytes, userId)
      }
    })
    if (error) {
      res.status(400).json({error})
      return
    }
    res.sendStatus(204)
  })

  app.delete('/api/profile', requireUser, (_req, res) => {
    db.transaction(() => {
      db.prepare('DELETE FROM profiles WHERE user_id = ?').run(res.locals.user.id)
      media.save(res.locals.user.id, [])
    })
    res.sendStatus(204)
  })
}
