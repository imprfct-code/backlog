import { createContext, useContext, useEffect, useState } from 'react'
import type { DiscoveryGame } from '../shared'
import type { Wish } from '../wishlist'
import { api } from './api'
import { recommendations } from './taste'
import { useRefresh } from './useRefresh'

type Feedback = (game: Wish) => Promise<void>
const noGames: DiscoveryGame[] = []
const empty = recommendations({games: [], wishlist: [], hidden: [], discovery: []})
export const Recommendations = createContext<(typeof empty) & {dismiss: Feedback, restore: Feedback}>({
  ...empty, dismiss: async () => {}, restore: async () => {},
})

export function useRecommendations() {
  return useContext(Recommendations)
}

export function useDiscovery(enabled: boolean) {
  const [games, setGames] = useState<DiscoveryGame[] | null>()
  const [attempt, setAttempt] = useState(0)
  const refresh = useRefresh(6 * 60, enabled)
  useEffect(() => {
    if (!enabled) return
    let active = true
    api<{games: DiscoveryGame[]}>('/api/discovery')
      .then(result => { if (active) setGames(current => result.games.length ? result.games : current ?? []) })
      .catch(() => { if (active) setGames(current => current ?? null) })
    return () => { active = false }
  }, [enabled, refresh, attempt])
  return {games: games ?? noGames, loading: enabled && games === undefined, failed: games === null, retry: () => setAttempt(n => n + 1)}
}
