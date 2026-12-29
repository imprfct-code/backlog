import { handleAsNodeRequest } from 'cloudflare:node'
import { DurableObject } from 'cloudflare:workers'
import { createApp } from './app.ts'
import { cloudDatabase } from './database.ts'
import { mergeReleases, upcomingGames } from './discovery.ts'
import { assetTimes, catalogVersion, type TimeLoader } from './times.ts'
import type { DiscoveryGame } from '../shared.ts'

interface Env {
  ASSETS: Fetcher
  BACKLOG: DurableObjectNamespace<Backlog>
  APP_ORIGIN?: string
}

function liveDiscovery(ctx: DurableObjectState, load: TimeLoader['discovery']) {
  type Schedule = {games: DiscoveryGame[], expires: number}
  let retryAfter = 0
  return async () => {
    const [bundled, saved] = await Promise.all([load(), ctx.storage.get<Schedule>('upcoming').catch(() => undefined)])
    const now = Date.now()
    if (now >= (saved?.expires ?? 0) && now >= retryAfter) {
      retryAfter = now + 15 * 60_000
      ctx.waitUntil(upcomingGames().then(games => {
        if (games.length) return ctx.storage.put('upcoming', {games, expires: now + 86_400_000})
      }).catch(() => {}))
    }
    return saved && bundled ? mergeReleases(bundled, saved.games) : bundled
  }
}

export class Backlog extends DurableObject<Env> {
  private readonly port: number
  private readonly syncNext: () => Promise<number>

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const catalog = assetTimes(env.ASSETS)
    const {app, syncNext} = createApp({
      db: cloudDatabase(ctx.storage),
      loadTimes: {...catalog, discovery: liveDiscovery(ctx, catalog.discovery)},
      origins: env.APP_ORIGIN ? [new URL(env.APP_ORIGIN).origin] : undefined,
      trustProxy: true,
    })
    const address = app.listen(0).address()
    if (!address || typeof address === 'string') throw new Error('Could not start the API')
    this.port = address.port
    this.syncNext = syncNext
    ctx.blockConcurrencyWhile(async () => {
      if (await ctx.storage.getAlarm() === null) await ctx.storage.setAlarm(Date.now() + 30_000)
    })
  }

  async alarm() {
    const next = await this.syncNext().catch(() => Date.now() + 60_000)
    await this.ctx.storage.setAlarm(next)
  }

  fetch(request: Request) {
    return handleAsNodeRequest(this.port, request)
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) {
      return new Response('Not found', { status: 404 })
    }
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      url.protocol = 'https:'
      return Response.redirect(url.href, 308)
    }

    // Express trusts one proxy. Only forward values supplied by the edge.
    const headers = new Headers(request.headers)
    headers.delete('forwarded')
    headers.delete('x-forwarded-host')
    headers.set('host', url.host)
    headers.set('x-forwarded-proto', url.protocol.slice(0, -1))
    headers.set('x-forwarded-for', headers.get('cf-connecting-ip') ?? '127.0.0.1')
    headers.set('cf-ipcountry', request.cf?.country ?? '')
    const catalog = request.method === 'GET' && ['/api/search', '/api/game-info', '/api/discovery'].includes(url.pathname)
    if (catalog) {
      url.searchParams.set('catalogVersion', String(catalogVersion))
      const hit = await caches.default.match(url.href).catch(() => undefined)
      if (hit) return hit
      headers.delete('cookie')
      headers.delete('authorization')
    }
    try {
      const response = await env.BACKLOG.getByName('app').fetch(new Request(request, { headers }))
      if (catalog && response.status === 200 && !response.headers.has('Set-Cookie') &&
          response.headers.get('Cache-Control')?.startsWith('public,')) {
        ctx.waitUntil(caches.default.put(url.href, response.clone()).catch(() => {}))
      }
      return response
    } catch {
      return Response.json({ error: 'Backlog is temporarily unavailable. Try again later.' }, {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      })
    }
  },
} satisfies ExportedHandler<Env>
