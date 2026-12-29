import type { Express } from 'express'
import { z } from 'zod'
import { priceBatchSize, psnLanguages, steamCountries, type GamePrices, type Regions, type StorePrice } from '../stores.ts'
import { requireUser } from './auth.ts'
import type { Database } from './database.ts'
import { limitRequests } from './limits.ts'
import { psnProducts } from './psn.ts'
import { steamItems, steamProducts } from './search.ts'
import { wishInput } from './wishlist.ts'

const steamCountry = z.enum(steamCountries)
const psnCountry = z.enum(Object.keys(psnLanguages))
const preferences = z.object({ Steam: steamCountry.or(z.literal('')), PSN: psnCountry.or(z.literal('')) })
const identity = wishInput.pick({ title: true, appId: true, psnId: true })
type Game = z.infer<typeof identity>
const request = z.object({
  regions: z.object({ Steam: steamCountry, PSN: psnCountry }),
  games: z.array(identity).min(1).max(priceBatchSize),
})

function productTitle(title: string) {
  return title.replace(/[®™]/g, '')
    .replace(/\s*(?:for )?\(?ps[45](?:\s*(?:&|and|\/)\s*ps[45])?\)?$/i, '')
    .replace(/\s*[-–:]?\s*standard edition$/i, '').trim() || title
}

function productKey(title: string) {
  const name = productTitle(title).toLowerCase()
  return name.normalize('NFD').replace(/[^\p{L}\p{N}+#]/gu, '') || name
}

function offer(url: string, current: string, original?: string, percent?: number): StorePrice {
  const sale = original && original !== current && percent && percent <= 100 ? { original, percent } : undefined
  return { url, current, sale }
}

async function playstation(game: Game, country: string): Promise<GamePrices> {
  const title = productTitle(game.title)
  const products = await psnProducts(title, country)
  const key = productKey(game.title)
  const matches = products.filter(product => product.id === game.psnId || productKey(product.name) === key)
  let item = matches.find(product => product.id === game.psnId && product.price) ??
    matches.find(product => product.price) ?? matches.at(0)
  // Localized editions may have a different name but share the same product ID.
  if (!item && psnLanguages[country] !== 'en' && products.some(product => product.price)) {
    const match = (await psnProducts(title, 'GB')).find(product => productKey(product.name) === key)
    item = products.find(product => product.id === match?.id)
  }
  if (!item) return {}
  const upcoming = item.__typename === 'Concept' || item.skus.some(sku => sku.type === 'PREORDER')
  const price = item.price
  if (!price || price.isTiedToSubscription || price.isExclusive || (!price.isFree && !/\d/.test(price.discountedPrice))) {
    return { upcoming }
  }
  const locale = psnLanguages[country] + '-' + country.toLowerCase()
  const url = 'https://store.playstation.com/' + locale + '/product/' + item.id
  const percent = Number(price.discountText?.match(/\d+/)?.[0])
  return { upcoming, PSN: offer(url, price.isFree ? 'Free' : price.discountedPrice, price.basePrice, percent) }
}

async function steam(games: Game[], country: string): Promise<GamePrices[]> {
  const ids = await Promise.all(games.map(async game => {
    if (game.appId) return game.appId
    const key = productKey(game.title)
    const results = await steamProducts(productTitle(game.title), country).catch(() => null)
    if (!results) return null
    return results.find(item => productKey(item.title) === key)?.appId
  }))
  const appIds = [...new Set(ids.flatMap(id => id ?? []))]
  const items = appIds.length ? await steamItems(appIds, country) : []
  return ids.map(id => {
    if (id === null) return { failed: true }
    const item = items.find(item => item.id === id)
    if (!item || item.success !== 1) return {}
    const option = item.best_purchase_option
    const upcoming = item.release && !!item.release.is_coming_soon
    const current = item.is_free ? 'Free' : option?.formatted_final_price
    if (!current) return { upcoming }
    const url = 'https://store.steampowered.com/app/' + id + '/?cc=' + country.toLowerCase()
    const discount = option?.hide_discount_pct_for_compliance || option?.price_cannot_be_displayed_as_discount
      ? undefined : option?.discount_pct
    return { upcoming, Steam: offer(url, current, option?.formatted_original_price, discount) }
  })
}

async function loadPrices(games: Game[], regions: Regions) {
  const failed: GamePrices = { failed: true }
  const [steamPrices, psnPrices] = await Promise.all([
    steam(games, regions.Steam).catch(() => games.map(() => failed)),
    Promise.all(games.map(game => playstation(game, regions.PSN).catch(() => failed))),
  ])
  return steamPrices.map((item, i) => {
    const psn = psnPrices[i]
    const upcoming = games[i].appId ? item.upcoming ?? psn.upcoming : psn.upcoming ?? item.upcoming
    return { ...item, ...psn, upcoming }
  })
}

export function registerPrices(app: Express, db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS store_regions (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      steam TEXT NOT NULL,
      psn TEXT NOT NULL
    )
  `)
  const read = db.prepare('SELECT steam AS Steam, psn AS PSN FROM store_regions WHERE user_id = ?')
  const save = db.prepare('INSERT OR REPLACE INTO store_regions (user_id, steam, psn) VALUES (?, ?, ?)')

  app.get('/api/store-regions', (req, res) => {
    const country = req.app.enabled('trust proxy') && req.get('cf-ipcountry')
    const regions = res.locals.user && read.get(res.locals.user.id)
    res.json({ country: steamCountry.safeParse(country).data ?? null, regions: regions ?? { Steam: '', PSN: '' } })
  })
  app.put('/api/store-regions', requireUser, (req, res) => {
    const { data } = preferences.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Choose a valid region for each store.' })
      return
    }
    save.run(res.locals.user.id, data.Steam, data.PSN)
    res.sendStatus(204)
  })

  const cache = new Map<string, { prices: GamePrices, expires: number }>()
  const limit = limitRequests(db, 'prices', {
    limit: 40, windowMs: 60_000, message: 'Too many price requests. Try again in a minute.',
  })
  app.post('/api/wishlist/prices', limit, async (req, res) => {
    const { data } = request.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Check the games and store regions.' })
      return
    }
    const { games, regions } = data
    const keys = games.map(game => JSON.stringify([regions, game]))
    const prices = keys.map(key => {
      const cached = cache.get(key)
      return cached && cached.expires > Date.now() ? cached.prices : undefined
    })
    const missing = games.flatMap((_, i) => prices[i] ? [] : [i])
    if (missing.length) {
      const fresh = await loadPrices(missing.map(i => games[i]), regions)
      missing.forEach((index, i) => {
        const item = fresh[i]
        prices[index] = item
        if (item.failed) return
        if (cache.size >= 2048) cache.delete(cache.keys().next().value!)
        cache.set(keys[index], { prices: item, expires: Date.now() + 900_000 })
      })
    }
    res.json({ prices })
  })
}
