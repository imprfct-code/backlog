import { useEffect, useState } from 'react'
import { sources } from '../shared'
import { priceBatchSize, storeRegions, type GamePrices, type StoreSettings } from '../stores'
import type { Wish } from '../wishlist'
import { api } from './api'
import { PlatformIcon } from './ui'

export function usePrices(wishlist: Wish[], settings?: StoreSettings) {
  const [prices, setPrices] = useState(new Map<string, GamePrices>())
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const regions = settings && storeRegions(settings)
  const key = ({title, appId, psnId}: Wish) => JSON.stringify([regions, title, appId, psnId])
  const get = (wish: Wish) => prices.get(key(wish))

  useEffect(() => {
    setFailed(false)
    if (!regions || !wishlist.length) return
    let active = true
    const next = new Map<string, GamePrices>()
    const missing = wishlist.filter(wish => {
      const saved = get(wish)
      if (!saved || saved.failed) return true
      next.set(key(wish), saved)
      return false
    })
    async function load() {
      for (let i = 0; i < missing.length; i += priceBatchSize) {
        const batch = missing.slice(i, i + priceBatchSize)
        const games = batch.map(({title, appId, psnId}) => ({title, appId, psnId}))
        const {prices} = await api<{prices: GamePrices[]}>('/api/wishlist/prices', 'POST', {regions, games})
        if (!active) return
        batch.forEach((game, index) => next.set(key(game), prices[index]))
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
