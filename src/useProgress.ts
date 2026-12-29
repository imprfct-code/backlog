import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { applyProgress, sources, type Game, type GameProgress, type Source, type SyncStatus } from '../shared'
import { api } from './api'

type Snapshot = {sync: SyncStatus, games: GameProgress[]}
type Result = Snapshot & {updated: number, errors: string[]}

function summary({updated, errors}: Result) {
  if (!updated) return errors.join(' ') || 'Progress is up to date'
  const message = 'Updated ' + updated + (updated === 1 ? ' game' : ' games')
  return errors.length ? message + '. ' + errors.join(' ') : message
}

export function useProgress(setGames: Dispatch<SetStateAction<Game[]>>, notify: (text: string) => void, announce: (text: string) => void) {
  const [status, setStatus] = useState<SyncStatus>({})
  const [busy, setBusy] = useState(false)
  const version = useRef(0)
  const linked = sources.filter(source => status[source])
  const since = Math.max(0, ...linked.map(source => status[source]?.syncedAt ?? 0))

  function load(next: SyncStatus = {}) {
    version.current++
    setBusy(false)
    setStatus(next)
  }

  function disconnect(source: Source) {
    load({...status, [source]: undefined})
  }

  function apply({sync, games}: Snapshot) {
    setStatus(sync)
    if (!games.length) return
    const progress = new Map(games.map(game => [game.id, game]))
    setGames(current => current.map(game => {
      const item = progress.get(game.id)
      if (!item || game.hidden || game.detached || !game.externalId) return game
      const next = applyProgress(game, item)
      return next.activity === item.activity ? next : {...next, activity: item.activity}
    }))
  }

  async function sync() {
    if (busy) return
    const request = ++version.current
    setBusy(true)
    try {
      const result = await api<Result>('/api/sync', 'POST')
      if (request !== version.current) return
      apply(result)
      if (result.errors.length) notify(summary(result))
      else announce(summary(result))
    } catch (error) {
      if (request === version.current) notify(error instanceof Error ? error.message : 'Could not sync progress.')
    } finally {
      if (request === version.current) setBusy(false)
    }
  }

  useEffect(() => {
    if (!linked.length || busy) return
    let active = true
    let checkedAt = Date.now()
    async function refresh() {
      if (document.hidden || Date.now() - checkedAt < 60_000) return
      checkedAt = Date.now()
      const request = version.current
      const result = await api<Snapshot>('/api/sync?since=' + since).catch(() => null)
      if (active && result && request === version.current) apply(result)
    }
    const timer = setInterval(refresh, 5 * 60_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [linked.length, since, busy])

  return {load, disconnect, control: linked.length ? {busy, sync, linked} : undefined}
}
