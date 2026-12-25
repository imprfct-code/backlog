import { once } from 'node:events'
import type { DatabaseSync } from 'node:sqlite'
import type { Express } from 'express'
import { rateLimit } from 'express-rate-limit'
import { requireUser } from './auth.ts'
import { psnAvatar } from './psn.ts'
import { steamAvatar } from './steam.ts'

const hosts = {
  Steam: [
    'avatars.steamstatic.com',
    'avatars.akamai.steamstatic.com',
    'avatars.fastly.steamstatic.com',
    'avatars.cloudflare.steamstatic.com',
    'steamcdn-a.akamaihd.net',
  ],
  PSN: [
    'image.api.playstation.com',
    'static-resource.np.community.playstation.net',
    'psn-rsc.prod.dl.playstation.net',
  ],
}
const maxBytes = 2 * 1024 * 1024

function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg'
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png'
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  throw new Error('Unsupported avatar format')
}

async function download(platform: keyof typeof hosts, profile: string) {
  const signal = AbortSignal.timeout(12_000)
  const address = platform === 'Steam'
    ? await steamAvatar(profile, signal)
    : await Promise.race([psnAvatar(profile), once(signal, 'abort').then(() => undefined)])
  if (!address) throw new Error('Missing avatar')
  const url = new URL(address)
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !hosts[platform].includes(url.hostname)) {
    throw new Error('Invalid avatar URL')
  }

  const response = await fetch(url, { redirect: 'error', signal })
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    throw new Error('Avatar unavailable')
  }
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > maxBytes) throw new Error('Avatar too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

export function registerProfileAvatar(app: Express, db: DatabaseSync) {
  const lookup = db.prepare('SELECT profile FROM import_profiles WHERE user_id = ? AND platform = ?')
  const limit = rateLimit({
    windowMs: 60_000,
    limit: 10,
    keyGenerator: (_req, res) => res.locals.user.id,
    legacyHeaders: false,
    standardHeaders: 'draft-8',
    message: { error: 'Too many avatar requests. Try again in a minute.' },
  })

  app.get('/api/import/:platform/avatar', requireUser, limit, async (req, res) => {
    const { platform } = req.params
    if (platform !== 'Steam' && platform !== 'PSN') {
      res.status(400).json({ error: 'Select Steam or PSN.' })
      return
    }
    const profile = lookup.get(res.locals.user.id, platform)?.profile
    if (typeof profile !== 'string' || !profile) {
      res.status(404).json({ error: `Connect a ${platform} profile first.` })
      return
    }
    const key = platform === 'Steam' ? process.env.STEAM_API_KEY : process.env.PSN_NPSSO
    if (!key?.trim()) {
      res.status(503).json({ error: `${platform} sync is not configured.` })
      return
    }
    try {
      const image = await download(platform, profile)
      res.type(imageType(image)).send(image)
    } catch {
      res.status(502).json({ error: `Could not load your ${platform} avatar. Try again later.` })
    }
  })
}
