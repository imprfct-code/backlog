import { useEffect, useRef, useState } from 'react'
import { lookup, sameGame, type Wish } from '../wishlist'
import { api } from './api'

const guestKey = 'backlog.guest.wishlist'
type Result = { wishlist: Wish[] }

export function useWishlist(owner: string | null | undefined, needed: boolean) {
  const [started, setStarted] = useState(false)
  const enabled = needed || started
  const [items, setItems] = useState<Wish[]>([])
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const revision = useRef(0)

  useEffect(() => {
    if (owner === undefined || !enabled) return
    setStarted(true)
    const request = ++revision.current
    setFailed(false)
    setLoading(true)
    setItems([])
    async function load() {
      const items = owner ? (await api<Result>('/api/wishlist')).wishlist
        : JSON.parse(localStorage.getItem(guestKey) ?? '[]')
      if (!Array.isArray(items)) throw new Error('Invalid wishlist')
      if (request === revision.current) setItems(items)
    }
    load().catch(() => {
      if (request === revision.current) setFailed(true)
    }).finally(() => {
      if (request === revision.current) setLoading(false)
    })
    return () => { revision.current++ }
  }, [owner, attempt, enabled])

  function store(next: Wish[]) {
    if (!owner) localStorage.setItem(guestKey, JSON.stringify(next))
    setItems(next)
  }

  async function change(wish: Wish, add: boolean) {
    if (loading || failed) throw new Error('Open Wishlist to reload your games.')
    if (owner) {
      const request = ++revision.current
      const result = await api<Result>('/api/wishlist', add ? 'POST' : 'DELETE', wish)
      if (request === revision.current) setItems(result.wishlist)
    } else {
      const other = items.filter(item => !sameGame(item, wish))
      store(add ? [wish, ...other] : other)
    }
  }

  function acquired(games: Wish[]) {
    if (loading) {
      setAttempt(n => n + 1)
      return
    }
    if (!items.length) return
    const owned = lookup(games)
    const remaining = items.filter(item => !owned(item))
    if (remaining.length !== items.length) store(remaining)
  }

  return {items, change, acquired, loading, failed, retry: () => setAttempt(n => n + 1)}
}
