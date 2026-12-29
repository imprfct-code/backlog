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
  const [failed, setFailed] = useState(false)
  const regions = settings && storeRegions(settings)
  const get = (wish: Wish) => regions && prices.get(priceKey(wish, regions))

  useEffect(() => {
    setFailed(false)
    if (!wishlist.length) return
    let active = true
    const next = new Map<string, GamePrices>()
    async function load() {
      if (!regions) return
      for (let i = 0; i < wishlist.length; i += priceBatchSize) {
        const batch = wishlist.slice(i, i + priceBatchSize)
        const prices = await pricesFor(batch, regions)
        if (!active) return
        batch.forEach((game, index) => next.set(priceKey(game, regions), prices[index]))
        if (prices.some(item => item.failed)) setFailed(true)
        setPrices(new Map(next))
      }
    }
    load().catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [wishlist, settings, attempt])

  return { get, regions, failed, retry: () => setAttempt(n => n + 1) }
}

export function storeLinks(prices?: GamePrices) {
  if (!prices) return null
  if (!prices.Steam && !prices.PSN) return null
  return <div className="wish-prices">
    {sources.map(store => {
      const price = prices[store]
      if (!price) return null
      const {current, sale, url} = price
      const label = store + ' · ' + current + (sale ? ', ' + sale.percent + '% off, previously ' + sale.original : '')
      return <a key={store} href={url} target="_blank" rel="noreferrer" aria-label={label} title={label}>
        <PlatformIcon platform={store}/>
        <strong>{current}</strong>
        {sale && <><span>−{sale.percent}%</span><s>{sale.original}</s></>}
      </a>
    })}
  </div>
}
