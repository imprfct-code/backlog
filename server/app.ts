import express, { type ErrorRequestHandler } from 'express'
import helmet from 'helmet'
import { registerAuth } from './auth.ts'
import { registerBackground } from './background.ts'
import { consoleTimes } from './consoleTimes.ts'
import { registerWishlist } from './wishlist.ts'
import { registerPrices, registerRegions } from './prices.ts'
import { registerGameInfo } from './gameInfo.ts'
import { registerLibrary } from './library.ts'
import { registerLists } from './lists.ts'
import { registerNotifications } from './notifications.ts'
import { registerProfileAvatar } from './profileAvatar.ts'
import { registerProfiles } from './profiles.ts'
import { registerPlan } from './plan.ts'
import { registerSearch } from './search.ts'
import { registerTiers } from './tiers.ts'
import { registerYears } from './years.ts'
import type { Database } from './database.ts'
import { registerTimes, type TimeLoader } from './times.ts'

type AppOptions = {
  db: Database
  loadTimes: TimeLoader
  origins?: string[]
  development?: boolean
  trustProxy: boolean
}

export function createApp({ db, loadTimes: catalog, origins, development, trustProxy }: AppOptions) {
  const app = express()
  if (trustProxy) app.set('trust proxy', 1)
  app.use((req, res, next) => {
    const origin = origins
      ? origins.find(value => new URL(value).host === req.host)
      : req.protocol + '://' + req.host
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
  app.use(['/api/import', '/api/times', '/api/lists'], express.json({ limit: '12mb' }))
  app.use(['/api/tiers', '/api/games/status', '/api/games/visibility', '/api/games/delete', '/api/games/playing-order'], express.json({ limit: '2mb' }))
  app.use('/api/background', express.json({ limit: '3mb' }))
  app.use('/api/profile', express.json({ limit: '4mb' }))
  app.use('/api/avatar', express.json({ limit: '400kb' }))
  app.use('/api', express.json())

  registerAuth(app, db)
  const estimates = consoleTimes(db, catalog)
  const loadTimes = {...catalog, times: estimates.times}
  const regions = registerRegions(app, db)
  const syncLibrary = registerLibrary(app, db, loadTimes)
  registerNotifications(app, db)
  registerLists(app, db)
  registerWishlist(app, db)
  const checkWishes = registerPrices(app, db, regions)
  registerBackground(app, db)
  registerProfileAvatar(app, db)
  registerPlan(app, db)
  const topTier = registerTiers(app, db)
  registerProfiles(app, db, topTier)
  registerYears(app, db)
  registerTimes(app, loadTimes)
  registerSearch(app, db)
  registerGameInfo(app, db, loadTimes)
  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Unknown endpoint.' }) })
  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error.type === 'entity.too.large') res.status(413).json({ error: 'Choose a file under 12 MB.' })
    else if (error.status === 400) res.status(400).json({ error: 'Invalid request.' })
    else res.status(500).json({ error: 'Something went wrong. Try again.' })
  }
  app.use(handleError)
  async function syncNext() {
    const next = await syncLibrary()
    const wishes = await checkWishes()
    await estimates.refresh()
    return Math.min(next, wishes)
  }
  return {app, syncNext}
}
