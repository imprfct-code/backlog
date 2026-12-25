import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { Game } from '../shared'
import { Cover, GameStatus, Modal } from './ui'
import { matchesTitle } from './games'
import './hidden-games.css'

type Props = {
  games: Game[]
  restore: (game: Game) => Promise<void>
  remove: (game: Game) => Promise<void>
}

export default function HiddenGames({games, restore, remove}: Props) {
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<Game>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const matches = games.filter(game => matchesTitle(game.title, query))

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
      setDeleting(undefined)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function cancel() {
    if (busy) return
    setError('')
    setDeleting(undefined)
  }

  return <div className="stack hidden-games">
    <h2 id="dialog-title">Hidden games</h2>
    {!games.length ? <p className="muted">No hidden games.</p> : <>
      <p className="muted">Sync skips hidden games. Restoring a game also makes any public review visible again.</p>
      {(games.length > 5 || query) && <input type="search" aria-label="Search hidden games" placeholder="Find a hidden game"
        value={query} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }}/>}
      <div className="hidden-list">
        {!matches.length && <p className="muted">No matching games.</p>}
        {matches.map(game => <div key={game.id} className="row">
          <span className="mini"><Cover game={game}/></span>
          <div className="hidden-title"><bdi>{game.title}</bdi>
            <div className="row muted">{game.platform}<GameStatus status={game.status}/></div>
          </div>
          <button disabled={busy} className="link push" aria-label={'Restore ' + game.title + ' on ' + game.platform}
            onClick={() => run(() => restore(game))}>Restore</button>
          <button disabled={busy} className="icon-btn" title="Delete permanently"
            aria-label={'Delete ' + game.title + ' on ' + game.platform + ' permanently'}
            onClick={() => { setError(''); setDeleting(game) }}><Trash2 size={16}/></button>
        </div>)}
      </div>
    </>}
    {error && !deleting && <p role="alert" className="error">{error}</p>}
    {deleting && <Modal close={cancel} labelledBy="delete-title">
      <div className="stack">
        <h2 id="delete-title">Delete forever?</h2>
        <p><bdi>{deleting.title}</bdi> ({deleting.platform})</p>
        <p className="muted">This deletes your progress, notes and review. You won’t be able to restore them.
          {deleting.externalId && ' Future imports will skip this game.'}</p>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="row">
          <button className="btn" disabled={busy} onClick={cancel}>Cancel</button>
          <button className="btn danger push" disabled={busy} onClick={() => run(() => remove(deleting))}>Delete forever</button>
        </div>
      </div>
    </Modal>}
  </div>
}
