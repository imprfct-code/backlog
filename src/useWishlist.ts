import { useEffect, useMemo, useRef, useState } from 'react'
import { catalogId } from '../catalog'
import { releaseKey } from '../tiers'
import { dismissalPeriod, lookup, sameGame, type Dismissal, type Wish } from '../wishlist'
import { api } from './api'

const guestKey = 'backlog.guest.wishlist'
const dismissedKey = 'backlog.guest.dismissed'
const empty: never[] = []
type Result = {wishlist: Wish[], dismissed?: Dismissal[]}

function without(dismissed: Dismissal[], games: Wish[]) {
  if (!dismissed.length) return dismissed
  const keys = new Set(games.map(game => releaseKey(game.title)))
  const ids = new Set(games.map(catalogId).filter(id => id !== undefined))
  return dismissed.filter(game => !keys.has(releaseKey(game.title)) && !ids.has(catalogId(game) ?? 0))
}

function useDismissals(history: Dismissal[]) {
  const [tick, setTick] = useState(0)
  const {dismissed, reduced, next} = useMemo(() => {
    const now = Date.now()
    const dismissed: Dismissal[] = []
    const reduced: Dismissal[] = []
    let next = Infinity
    for (const game of history) {
      const until = game.dismissedAt + dismissalPeriod
      if (until > now) {
        dismissed.push(game)
        next = Math.min(next, until)
      } else if (until + dismissalPeriod > now) {
        reduced.push(game)
        next = Math.min(next, until + dismissalPeriod)
      }
    }
    return {dismissed, reduced, next}
  }, [history, tick])
  useEffect(() => {
    if (!Number.isFinite(next)) return
    const timer = setTimeout(() => setTick(value => value + 1), Math.min(dismissalPeriod, next - Date.now()))
    return () => clearTimeout(timer)
  }, [next, tick])
  return {dismissed, reduced}
}

export function useWishlist(owner: string | null | undefined, enabled: boolean) {
  const [items, setItems] = useState<Wish[]>([])
  const [history, setHistory] = useState<Dismissal[]>([])
  const [loadedOwner, setLoadedOwner] = useState<string | null>()
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const revision = useRef(0)
  const pending = useRef(Promise.resolve())
  const feedbackState = useDismissals(loadedOwner === owner ? history : empty)

  useEffect(() => {
    if (owner === undefined || !enabled) return
    const request = ++revision.current
    pending.current = Promise.resolve()
    setFailed(false)
    setLoading(true)
    setItems([])
    setHistory([])
    async function load() {
      const {wishlist, dismissed = []} = owner ? await api<Result>('/api/wishlist') : {
        wishlist: JSON.parse(localStorage.getItem(guestKey) ?? '[]'),
        dismissed: JSON.parse(localStorage.getItem(dismissedKey) ?? '[]'),
      }
      if (!Array.isArray(wishlist) || !Array.isArray(dismissed)) throw new Error('Invalid wishlist')
      if (request === revision.current) {
        setItems(wishlist)
        if (!owner && dismissed.length) {
          const recent = dismissed.filter((game: Dismissal) => game.dismissedAt > Date.now() - 2 * dismissalPeriod)
          storeDismissals(recent)
        } else setHistory(dismissed)
        setLoadedOwner(owner)
      }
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

  function storeDismissals(next: Dismissal[]) {
    if (!owner) localStorage.setItem(dismissedKey, JSON.stringify(next))
    setHistory(next)
  }

  // Wishlist changes can also restore dismissed games. Apply both responses in click order.
  function update<T>(send: () => Promise<T>, apply: (result: T) => void) {
    const request = revision.current
    const next = pending.current.then(async () => {
      if (request !== revision.current) return
      const result = await send()
      if (request === revision.current) apply(result)
    })
    pending.current = next.catch(() => {})
    return next
  }

  async function feedback({title, cover, appId, genre}: Wish, hide: boolean) {
    if (loading || failed) throw new Error('Reload your recommendations and try again.')
    const game = {title, cover, appId, genre}
    if (owner) {
      return update(
        () => api<{games: Dismissal[]}>('/api/recommendations/dismissed', hide ? 'POST' : 'DELETE', game),
        result => setHistory(result.games),
      )
    }
    const remaining = without(history, [game])
    storeDismissals(hide ? [{...game, dismissedAt: Date.now()}, ...remaining] : remaining)
  }

  async function change(wish: Wish, add: boolean) {
    if (loading || failed) throw new Error('Open Wishlist to reload your games.')
    if (owner) {
      return update(() => api<Result>('/api/wishlist', add ? 'POST' : 'DELETE', wish), result => {
        setItems(result.wishlist)
        if (add) setHistory(current => without(current, [wish]))
      })
    }
    const other = items.filter(item => !sameGame(item, wish))
    store(add ? [wish, ...other] : other)
    if (add && history.length) storeDismissals(without(history, [wish]))
  }

  function acquired(games: Wish[]) {
    if (history.length) storeDismissals(without(history, games))
    if (loading) {
      setAttempt(n => n + 1)
      return
    }
    if (!items.length) return
    const owned = lookup(games)
    const remaining = items.filter(item => !owned(item))
    if (remaining.length !== items.length) store(remaining)
  }

  return {
    items: loadedOwner === owner ? items : empty, ...feedbackState,
    change, feedback, acquired, loading: loading || (loadedOwner !== owner && !failed), failed, retry: () => setAttempt(n => n + 1),
  }
}
