import { useEffect, useState } from 'react'
import { sources } from '../shared'
import { cachePrices, priceBatchSize, priceKey, storeRegions, type GamePrices, type StoreSettings } from '../stores'
import type { Wish } from '../wishlist'
import { api } from './api'
import { PlatformIcon } from './ui'

const pricesFor = cachePrices(async (items, regions) => {
  const games = items.map(({title, appId, psnId}) => ({title, appId, psnId}))
  const {prices} = await api<{prices: GamePrices[]}>('/api/wishlist/prices', 'POST', {regions, games})
  return prices
}, 512, 5 * 60_000)

export function usePrices(wishlist: Wish[], settings?: StoreSettings) {
  const [prices, setPrices] = useState(new Map<string, GamePrices>())
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<{wishlist: Wish[], settings?: StoreSettings, attempt: number}>()
  const loading = wishlist.length > 0 &&
    (settled?.wishlist !== wishlist || settled.settings !== settings || settled.attempt !== attempt)
  const regions = settings && storeRegions(settings)
  const get = (wish: Wish) => regions && prices.get(priceKey(wish, regions))

  useEffect(() => {
    if (!wishlist.length || !regions) return
    let active = true
    const next = new Map<string, GamePrices>()
    const load = async () => {
      for (let i = 0; i < wishlist.length; i += priceBatchSize) {
        const batch = wishlist.slice(i, i + priceBatchSize)
        const prices = await pricesFor(batch, regions)
        if (!active) return
        batch.forEach((game, index) => next.set(priceKey(game, regions), prices[index]))
        setPrices(new Map(next))
      }
    }
    load().catch(() => {
      if (active) setPrices(next)
    }).finally(() => {
      if (active) setSettled({wishlist, settings, attempt})
    })
    return () => { active = false }
  }, [wishlist, settings, attempt])

  return { get, regions, loading, retry: () => setAttempt(n => n + 1) }
}

export function storeLinks(prices?: GamePrices) {
  if (!prices) return null
  if (!prices.Steam && !prices.PSN) return null
  return <div className="wish-prices">
    {sources.map(store => {
      const price = prices[store]
      if (!price) return null
      const {current, sale, url} = price
      const label = store + ' ' + current + (sale ? ', ' + sale.percent + '% off, previously ' + sale.original : '')
      return <a key={store} href={url} target="_blank" rel="noreferrer" aria-label={label} title={label}>
        <PlatformIcon platform={store}/>
        <strong>{current}</strong>
        {sale && <><span>−{sale.percent}%</span><s>{sale.original}</s></>}
      </a>
    })}
  </div>
}
