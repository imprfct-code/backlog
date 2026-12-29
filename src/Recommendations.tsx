import { createContext, useContext, useEffect, useState } from 'react'
import type { DiscoveryGame } from '../shared'
import type { Wish } from '../wishlist'
import { api } from './api'
import { recommendations } from './taste'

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
  useEffect(() => {
    if (!enabled) {
      if (games === null) setGames(undefined)
      return
    }
    if (games !== undefined) return
    let active = true
    api<{games: DiscoveryGame[]}>('/api/discovery')
      .then(result => { if (active) setGames(result.games) })
      .catch(() => { if (active) setGames(null) })
    return () => { active = false }
  }, [enabled, games])
  return {games: games ?? noGames, loading: enabled && games === undefined, failed: games === null, retry: () => setGames(undefined)}
}
