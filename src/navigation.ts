import { useCallback, useEffect, useState } from 'react'
import { catalog } from '../catalog'
import type { Game, GameInput, PlayPlan } from '../shared'
import type { Page } from './TopBar'
import { newGame } from './games'

const routes: Record<Page, string> = {
  Discover: '/discover',
  Library: '/library',
  'Tier list': '/tier-list',
  Statistics: '/statistics',
}

type LibraryKey = 'q' | 'status' | 'platform' | 'genre' | 'favorites' | 'sort' | 'view'
export type LibraryQuery = {
  params: URLSearchParams
  update: (changes: Partial<Record<LibraryKey, string>>) => void
}

const panels = ['account', 'import', 'random', 'time', 'plan', 'add', 'samples'] as const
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

export function useNavigation(games: Game[], plan: PlayPlan | null) {
  const [url, setUrl] = useState(() => new URL(location.href))
  const [shareId, setShareId] = useState<string | null>(null)
  const path = url.pathname.replace(/\/$/, '')
  const publicId = /^\/tier\/([^/]+)$/.exec(path)?.[1]
  const page: Page = publicId ? 'Tier list' :
    (Object.keys(routes) as Page[]).find(name => routes[name] === path) ?? 'Discover'

  useEffect(() => {
    const restore = () => setUrl(new URL(location.href))
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])

  function navigate(next: Page, replace = false) {
    const path = next === 'Tier list' && shareId ? '/tier/' + shareId : routes[next]
    if (replace || history.state?.overlay) history.replaceState(null, '', path)
    else if (location.pathname + location.search !== path) history.pushState(null, '', path)
    setUrl(new URL(location.href))
    window.scrollTo(0, 0)
  }

  function init(defaultPage: Page, ownTier: string | null, reset: boolean) {
    setShareId(ownTier)
    if (reset || location.pathname === '/') navigate(defaultPage, true)
  }

  function open(next?: Dialog) {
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
  }

  const updateLibrary = useCallback<LibraryQuery['update']>(changes => {
    const next = new URL(location.href)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.searchParams.set(key, value)
      else next.searchParams.delete(key)
    }
    history.replaceState(history.state, '', next)
    setUrl(next)
  }, [])

  const onVisibility = useCallback((id: string | null) => {
    setShareId(id)
    if (!location.pathname.startsWith('/tier')) return
    const next = new URL(location.href)
    next.pathname = id ? '/tier/' + id : routes['Tier list']
    history.replaceState(history.state, '', next)
    setUrl(next)
  }, [])

  return {
    page, init, navigate, onVisibility, open, dialog: readDialog(url, games, plan),
    publicId: publicId !== shareId ? publicId : undefined,
    libraryQuery: {params: url.searchParams, update: updateLibrary},
  }
}
