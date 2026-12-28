import { useCallback, useEffect, useRef, useState } from 'react'
import { catalog } from '../catalog'
import type { Game, GameInput, PlayPlan } from '../shared'
import type { Page } from './TopBar'
import { newGame } from './games'

const routes: Record<Page, string> = {
  Discover: '/discover',
  Library: '/library',
  Profile: '/profile',
  Wishlist: '/wishlist',
  'Tier list': '/tier-list',
  Statistics: '/statistics',
}

type LibraryKey = 'q' | 'status' | 'platform' | 'genre' | 'favorites' | 'sort' | 'view' | 'guide' | 'left' | 'list' | 'year'
export type LibraryQuery = {
  params: URLSearchParams
  shelves: boolean
  browse: () => void
  home: () => void
  update: (changes: Partial<Record<LibraryKey, string>>) => void
}

const panels = ['menu', 'account', 'import', 'playstation', 'random', 'time', 'plan', 'add', 'hidden', 'cleanup', 'samples'] as const
type Dialog = typeof panels[number] | Game | {entry: GameInput}

function readDialog(url: URL, games: Game[], plan: PlayPlan | null): Dialog | undefined {
  const panel = panels.find(name => name === url.searchParams.get('panel'))
  if (panel) return panel === 'plan' && !plan ? undefined : panel
  const gameId = url.searchParams.get('game')
  if (gameId) return games.find(game => game.id === gameId)
  const appId = url.searchParams.get('app')
  if (appId) {
    const entry = catalog.find(game => String(game.appId) === appId)
    if (entry) return {entry: newGame(entry)}
  }
}

function removeDialog(url: URL) {
  for (const key of ['panel', 'game', 'app']) url.searchParams.delete(key)
}

export function useNavigation(games: Game[], plan: PlayPlan | null, username?: string) {
  const [url, setUrl] = useState(() => new URL(location.href))
  const confirmDismiss = useRef<(() => void) | null>(null)
  const [shareId, setShareId] = useState<string | null>(null)
  const path = url.pathname.replace(/\/$/, '')
  const profileName = /^\/profile\/([^/]+)$/.exec(path)?.[1].toLowerCase()
  const handle = /^\/tier-list\/([^/]+)$/.exec(path)?.[1].toLowerCase()
  const oldId = /^\/tier\/([^/]+)$/.exec(path)?.[1]
  const publicId = handle ?? oldId
  const page: Page = profileName ? 'Profile' : publicId ? 'Tier list' :
    (Object.keys(routes) as Page[]).find(name => routes[name] === path) ?? 'Discover'

  useEffect(() => {
    const overlay = history.state?.overlay
    function restore() {
      if (overlay && confirmDismiss.current) {
        history.pushState({overlay: true}, '', url)
        confirmDismiss.current()
        return
      }
      setUrl(new URL(location.href))
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [url])

  function navigate(next: Page, replace = false) {
    const path = (next === 'Tier list' || next === 'Profile') && username ? routes[next] + '/' + username : routes[next]
    if (replace || history.state?.overlay) history.replaceState(null, '', path)
    else if (location.pathname + location.search !== path) history.pushState(null, '', path)
    setUrl(new URL(location.href))
    window.scrollTo(0, 0)
  }

  function init(defaultPage: Page, ownTier: string | null, reset: boolean, owner?: string) {
    setShareId(ownTier)
    if (reset || location.pathname === '/') navigate(defaultPage, true)
    else if (owner && (location.pathname === '/tier-list' || location.pathname === '/tier/' + ownTier)) {
      const target = new URL(location.href)
      target.pathname = '/tier-list/' + owner
      history.replaceState(history.state, '', target)
      setUrl(target)
    }
  }

  const open = useCallback((next?: Dialog) => {
    confirmDismiss.current = null
    const target = new URL(location.href)
    removeDialog(target)
    if (!next) {
      if (history.state?.overlay) return history.back()
      history.replaceState(null, '', target)
    } else {
      if (typeof next === 'string') target.searchParams.set('panel', next)
      else if ('id' in next) target.searchParams.set('game', next.id)
      else target.searchParams.set('app', String(catalog.find(item => item.cover === next.entry.cover)?.appId))
      if (history.state?.overlay) history.replaceState({overlay: true}, '', target)
      else history.pushState({overlay: true}, '', target)
    }
    setUrl(target)
  }, [])

  const updateLibrary = useCallback<LibraryQuery['update']>(changes => {
    const next = new URL(location.href)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.searchParams.set(key, value)
      else next.searchParams.delete(key)
    }
    if (next.pathname === '/library' && !next.searchParams.has('view') && !('guide' in changes)) {
      next.searchParams.set('view', 'all')
    }
    history.replaceState(history.state, '', next)
    setUrl(next)
  }, [])

  const browse = useCallback(() => {
    history.pushState(null, '', '/library?view=all')
    setUrl(new URL(location.href))
    window.scrollTo(0, 0)
  }, [])

  const onVisibility = useCallback((id: string | null) => {
    setShareId(id)
    if (!username || !location.pathname.startsWith('/tier')) return
    const next = new URL(location.href)
    next.pathname = '/tier-list/' + username
    history.replaceState(history.state, '', next)
    setUrl(next)
  }, [username])

  return {
    page, profileName, init, navigate, onVisibility, open, confirmDismiss, dialog: readDialog(url, games, plan),
    publicId: handle ? (handle === username ? undefined : handle) : oldId === shareId ? undefined : oldId,
    libraryQuery: {
      params: url.searchParams, update: updateLibrary, browse, home: () => navigate('Library'),
      shelves: !['view', 'status', 'q', 'genre', 'left', 'list', 'favorites', 'sort', 'platform'].some(key => url.searchParams.has(key)),
    },
  }
}
