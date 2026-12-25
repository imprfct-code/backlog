import { existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import express, { type ErrorRequestHandler } from 'express'
import helmet from 'helmet'
import { registerAuth } from './auth.ts'
import { registerBackground } from './background.ts'
import { registerWishlist } from './wishlist.ts'
import { registerLibrary } from './library.ts'
import { registerProfileAvatar } from './profileAvatar.ts'
import { registerPlan } from './plan.ts'
import { registerSearch } from './search.ts'
import { registerTiers } from './tiers.ts'
import { registerTimes } from './times.ts'

if (existsSync('.env')) process.loadEnvFile()
const development = process.argv.includes('--dev')
const port = Number(process.env.PORT ?? 4317)
const host = process.env.HOST ?? '127.0.0.1'
const origins = process.env.APP_ORIGIN
  ? [new URL(process.env.APP_ORIGIN).origin]
  : [`http://127.0.0.1:${port}`, `http://localhost:${port}`, 'https://backlog.imprfct.dev']

const app = express()
const server = createServer(app)
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1)
app.use((req, res, next) => {
  const origin = origins.find(value => new URL(value).host === req.host)
  if (!origin) {
    res.sendStatus(403)
    return
  }
  if (!['GET', 'HEAD'].includes(req.method) && req.get('origin') !== origin) {
    res.status(403).json({ error: 'Open Backlog directly to make changes.' })
    return
  }
  next()
})
app.use(helmet({
  strictTransportSecurity: false,
  contentSecurityPolicy: development ? false : {
    directives: {
      imgSrc: ["'self'", "blob:", 'https://*.steamstatic.com', 'https://*.playstation.com',
        'https://*.playstation.net', 'https://*.sonyentertainmentnetwork.com'],
      upgradeInsecureRequests: null,
      frameAncestors: ["'none'"],
    },
  },
}))
app.use(['/api/import', '/api/times'], express.json({ limit: '12mb' }))
app.use(['/api/tiers', '/api/games/status', '/api/games/delete'], express.json({ limit: '2mb' }))
app.use('/api/background', express.json({ limit: '3mb' }))
app.use('/api/avatar', express.json({ limit: '400kb' }))
app.use('/api', express.json())

mkdirSync('data', { recursive: true, mode: 0o700 })
const db = new DatabaseSync(process.env.DATABASE_PATH ?? 'data/backlog.sqlite')
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000')
registerAuth(app, db)
registerLibrary(app, db)
registerWishlist(app, db)
registerBackground(app, db)
registerProfileAvatar(app, db)
registerPlan(app, db)
registerTiers(app, db)
registerTimes(app)
registerSearch(app)
app.use('/api', (_req, res) => { res.status(404).json({ error: 'Unknown endpoint.' }) })
const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error.type === 'entity.too.large') res.status(413).json({ error: 'Choose a file under 12 MB.' })
  else if (error.status === 400) res.status(400).json({ error: 'Invalid request.' })
  else res.status(500).json({ error: 'Something went wrong. Try again.' })
}
app.use(handleError)

if (development) {
  const { createServer } = await import('vite')
  const vite = await createServer({ server: { middlewareMode: true, ws: { server } } })
  app.use(vite.middlewares)
} else {
  app.use(express.static('dist'))
  app.get(['/library', '/wishlist', '/discover', '/tier-list', '/tier-list/:username', '/statistics', '/tier/:id'], (_req, res) => res.sendFile('index.html', {root: 'dist'}))
}
server.listen(port, host, () => console.log(`Backlog running on http://${host}:${port}`))
