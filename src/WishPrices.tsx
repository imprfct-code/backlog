import { useEffect, useState } from 'react'
import { sources } from '../shared'
import { cachePrices, priceBatchSize, priceKey, storeRegions, type GamePrices, type StoreSettings } from '../stores'
import type { Wish } from '../wishlist'
import { api } from './api'
import { PlatformIcon } from './ui'
import { useRefresh } from './useRefresh'

const pricesFor = cachePrices(async (items, regions) => {
  const games = items.map(({title, appId, psnId}) => ({title, appId, psnId}))
  const {prices} = await api<{prices: GamePrices[]}>('/api/wishlist/prices', 'POST', {regions, games})
  return prices
}, 512, 15 * 60_000)

export function usePrices(wishlist: Wish[], settings?: StoreSettings) {
  const [prices, setPrices] = useState(new Map<string, GamePrices>())
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<{wishlist: Wish[], settings?: StoreSettings, attempt: number}>()
  const loading = wishlist.length > 0 &&
    (settled?.wishlist !== wishlist || settled.settings !== settings || settled.attempt !== attempt)
  const regions = settings && storeRegions(settings)
  const refresh = useRefresh(60, !!settings && wishlist.length > 0)
  const get = (wish: Wish) => regions && prices.get(priceKey(wish, regions))

  useEffect(() => {
    if (!wishlist.length || !regions) return
    let active = true
    const next = new Map<string, GamePrices>()
    for (const game of wishlist) {
      const key = priceKey(game, regions)
      const previous = prices.get(key)
      if (previous) next.set(key, previous)
    }
    const load = async () => {
      for (let i = 0; i < wishlist.length; i += priceBatchSize) {
        const batch = wishlist.slice(i, i + priceBatchSize)
        const offers = await pricesFor(batch, regions).catch(() => undefined)
        if (!active) return
        if (!offers) {
          for (const game of wishlist.slice(i)) {
            const key = priceKey(game, regions)
            next.set(key, {...next.get(key), failed: true})
          }
          break
        }
        batch.forEach((game, index) => next.set(priceKey(game, regions), offers[index]))
        if (i + priceBatchSize < wishlist.length) setPrices(new Map(next))
      }
    }
    load().finally(() => {
      if (!active) return
      setPrices(next)
      setSettled({wishlist, settings, attempt})
    })
    return () => { active = false }
  }, [wishlist, settings, attempt, refresh])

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
