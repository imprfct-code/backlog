import { useState } from 'react'
import { Unlink } from 'lucide-react'
import type { Game } from '../shared'
import { api } from './api'
import { PlatformIcon } from './ui'

export const sources = ['Steam', 'PSN'] as const
export type Source = typeof sources[number]
export type ImportSettings = Record<Source, boolean> & { profiles: Partial<Record<Source, string>> }
export type ConnectionProps = {
  games: Game[]
  onDisconnect: (source: Source) => void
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
  const count = games.filter(game => game.platform === source && game.externalId && !game.detached).length
  if (!profile && !count) return null

  async function disconnect() {
    setBusy(true)
    setError('')
    try {
      await api('/api/import/' + source, 'DELETE')
      setPending(false)
      onDisconnect(source)
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="connection">
      <div className="row">
        <PlatformIcon platform={source}/>
        <strong>{source === 'PSN' ? 'PlayStation' : source}</strong>
        <button type="button" className="link push row" disabled={busy} aria-expanded={pending}
          aria-label={pending ? 'Cancel' : 'Disconnect ' + source} onClick={() => setPending(!pending)}>
          {pending ? 'Cancel' : <><Unlink size={14}/>Disconnect {source}</>}
        </button>
      </div>
      <p className="muted">{profile || (count === 1 ? '1 imported game' : count + ' imported games') + ' without a saved profile'}</p>
      {pending && <div className="disconnect">
        <p>{profile ? 'Remove this profile from Backlog?' : 'Detach the imported games from ' + source + '?'}
          {' '}You’ll keep your games, progress, notes and reviews. You can then edit each game’s platform.</p>
        <button type="button" className="btn danger" disabled={busy} onClick={disconnect}>Disconnect {source}</button>
      </div>}
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  )
}
