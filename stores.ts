import { requestCache } from './cache.ts'
import type { Source } from './shared.ts'
import type { Wish } from './wishlist.ts'

export type Regions = Record<Source, string>
export type StoreSettings = { country: string | null, regions: Regions }

export type StorePrice = {
  current: string
  amount: number
  sale?: { original: string, percent: number }
  url: string
}

export type GamePrices = Partial<Record<Source, StorePrice>> & {
  upcoming?: boolean
  release?: number
  releaseLabel?: string
  failed?: boolean
}
export const priceBatchSize = 6

type Product = Pick<Wish, 'title' | 'appId' | 'psnId'>
export type LoadPrices = (games: Product[], regions: Regions) => Promise<GamePrices[]>

export function priceKey({title, appId, psnId}: Product, regions: Regions) {
  return JSON.stringify([regions.Steam, regions.PSN, title, appId, psnId])
}

export function cachePrices(load: LoadPrices, size: number, ttlMs: number): LoadPrices {
  const cache = requestCache<GamePrices>(size, ttlMs, price => !price.failed)
  return (games, regions) => {
    const keys = games.map(game => priceKey(game, regions))
    const pending = new Map<string, Promise<GamePrices>>()
    const missing = new Map<string, Product>()
    keys.forEach((key, i) => {
      const hit = cache.get(key)
      if (hit) pending.set(key, hit)
      else missing.set(key, games[i])
    })
    if (missing.size) {
      const batch = load([...missing.values()], regions)
      Array.from(missing.keys()).forEach((key, i) => {
        pending.set(key, cache.load(key, () => batch.then(prices => prices[i] ?? {failed: true})))
      })
    }
    return Promise.all(keys.map(key => pending.get(key)!))
  }
}

export const steamCountries = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS ' +
  'MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU ' +
  'RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
  'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
).split(' ')

// Some PlayStation stores only return results in their local language.
export const psnLanguages: Record<string, string> = {
  AE: 'en', AR: 'es', AT: 'de', AU: 'en', BE: 'fr', BG: 'en', BH: 'en', BO: 'es', BR: 'pt', CA: 'en',
  CH: 'de', CL: 'es', CO: 'es', CR: 'es', CY: 'en', CZ: 'en', DE: 'de', DK: 'en', EC: 'es', ES: 'es',
  FI: 'en', FR: 'fr', GB: 'en', GR: 'en', GT: 'es', HK: 'en', HN: 'es', HR: 'en', HU: 'en', ID: 'en',
  IE: 'en', IL: 'en', IN: 'en', IS: 'en', IT: 'it', JP: 'ja', KR: 'ko', KW: 'en', LB: 'en', LU: 'fr',
  MT: 'en', MX: 'es', MY: 'en', NI: 'es', NL: 'nl', NO: 'en', NZ: 'en', OM: 'en', PA: 'es', PE: 'es',
  PH: 'en', PL: 'en', PT: 'pt', PY: 'es', QA: 'en', RO: 'en', RU: 'ru', SA: 'en', SE: 'en', SG: 'en',
  SI: 'en', SK: 'en', SV: 'es', TH: 'en', TR: 'en', TW: 'en', UA: 'uk', US: 'en', UY: 'es', ZA: 'en',
}

export function storeRegions({country, regions}: StoreSettings): Regions {
  return {
    Steam: regions.Steam || country || 'US',
    PSN: regions.PSN || (country && psnLanguages[country] ? country : 'US'),
  }
}
