import { useId, useRef, useState } from 'react'
import { Unlink } from 'lucide-react'
import type { Game } from '../shared'
import { api } from './api'
import { PlatformIcon } from './ui'

export const sources = ['Steam', 'PSN'] as const
export type Source = typeof sources[number]
export type ImportSettings = Record<Source, boolean> & { profiles: Partial<Record<Source, string>> }
export type ConnectionProps = {
  games: Game[]
  onDisconnect: (source: Source, removed: boolean) => void
}

type Props = ConnectionProps & {
  source: Source
  profile?: string
  busy: boolean
  setBusy: (busy: boolean) => void
}

export function Connection({source, profile, games, busy, setBusy, onDisconnect}: Props) {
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
        <PlatformIcon platform={source}/>
        <strong>{source === 'PSN' ? 'PlayStation' : source}</strong>
        <button ref={trigger} type="button" className="link push row" disabled={busy} aria-expanded={pending}
          aria-label={pending ? 'Cancel' : 'Disconnect ' + source} onClick={toggle}>
          {pending ? 'Cancel' : <><Unlink size={14}/>Disconnect {source}</>}
        </button>
      </div>
      <p className="muted">{profile || imports + ' without a saved profile'}</p>
      {pending && <div className="disconnect" role="group" aria-label={'Disconnect ' + source}>
        {count ? <>
          <p>Disconnect {source} and keep {imports}{hidden > 0 && ', including ' + hidden + ' hidden'}?</p>
          <button type="button" className="btn primary" disabled={busy} onClick={() => disconnect()}>Keep games</button>
          <p id={warning}>Deleting {count === 1 ? 'this game' : 'these games'} permanently erases
            {count === 1 ? ' its' : ' their'} progress, notes and reviews from Backlog and prevents future {source} imports
            from adding {count === 1 ? 'it' : 'them'} back</p>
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
