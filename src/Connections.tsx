import { useId, useRef, useState } from 'react'
import { Unlink } from 'lucide-react'
import { syncIntervalHours, type Game, type Source, type SyncStatus } from '../shared'
import { api } from './api'
import { PlatformIcon } from './ui'

export { sources, type Source } from '../shared'
export type ImportSettings = Record<Source, boolean> & { profiles: Partial<Record<Source, string>>, sync: SyncStatus }
export type ConnectionProps = {
  games: Game[]
  onDisconnect: (source: Source, removed: boolean) => void
}

type Props = ConnectionProps & {
  source: Source
  profile?: string
  sync: SyncStatus[Source]
  busy: boolean
  setBusy: (busy: boolean) => void
}

export function Connection({source, profile, sync, games, busy, setBusy, onDisconnect}: Props) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const warning = useId()
  const attached = games.filter(game => game.platform === source && game.externalId && !game.detached)
  const count = attached.length
  const hidden = attached.filter(game => game.hidden).length
  if (!profile && !count) return null

  async function disconnect(removeGames = false) {
    setBusy(true)
    setError('')
    try {
      await api('/api/import/' + source + (removeGames ? '?removeGames=1' : ''), 'DELETE')
      setPending(false)
      onDisconnect(source, removeGames)
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function toggle() {
    setError('')
    setPending(!pending)
  }

  const imports = count === 1 ? '1 imported game' : count + ' imported games'
  return (
    <div className="connection" onKeyDown={event => {
      if (!pending || event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (!busy) {
        toggle()
        trigger.current?.focus()
      }
    }}>
      <div className="row">
        <strong className="row"><PlatformIcon platform={source}/>{source === 'PSN' ? 'PlayStation' : source}</strong>
        <button ref={trigger} type="button" className="link push row" disabled={busy} aria-expanded={pending}
          aria-label={pending ? 'Cancel' : 'Disconnect ' + source} onClick={toggle}>
          {pending ? 'Cancel' : <><Unlink size={14}/>Disconnect</>}
        </button>
      </div>
      <p className="muted">{profile || imports + ' without a saved profile'}</p>
      {profile && <p className="muted">
        Progress syncs every {syncIntervalHours} hours.{' '}
        {sync?.syncedAt && <>Last synced {new Date(sync.syncedAt).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'})}.</>}
        {sync?.failed && <span className="error"> The latest sync failed. Check your connection or try again.</span>}
      </p>}
      {pending && <div className="disconnect" role="group" aria-label={'Disconnect ' + source}>
        {count ? <>
          <p>Disconnect {source} and keep {imports}{hidden > 0 && ', including ' + hidden + ' archived'}?</p>
          <button type="button" className="btn primary" disabled={busy} onClick={() => disconnect()}>
            {count === 1 ? 'Keep game' : 'Keep games'}
          </button>
          <p id={warning}>Deleting {count === 1 ? 'this game' : 'these games'} permanently removes progress, notes and reviews
            from Backlog. Future {source} imports will skip {count === 1 ? 'it' : 'them'}.</p>
          <button type="button" className="btn danger" disabled={busy} aria-describedby={warning}
            onClick={() => disconnect(true)}>Delete {count} {count === 1 ? 'game' : 'games'}</button>
        </> : <>
          <p>Disconnect this profile from Backlog?</p>
          <button type="button" className="btn" disabled={busy} onClick={() => disconnect()}>Disconnect {source}</button>
        </>}
      </div>}
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  )
}
