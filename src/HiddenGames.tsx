import { useEffect, useState } from 'react'
import { Archive, Trash2 } from 'lucide-react'
import type { Game } from '../shared'
import { api } from './api'
import { Cover, GameStatus, Modal } from './ui'
import { duration, matchesTitle } from './games'
import './hidden-games.css'

type Props = {
  games: Game[]
  restore: (game: Game) => Promise<void>
  archive: (games: Game[]) => Promise<void>
  remove: (game: Game) => Promise<void>
}

type View = 'Hidden' | 'Archive' | 'Clean up'

export default function HiddenGames({games, restore, remove, archive}: Props) {
  const hidden = games.filter(game => game.hidden && !game.archived)
  const archived = games.filter(game => game.archived)
  const imported = games.some(game => game.externalId)
  const [view, setView] = useState<View>(hidden.length ? 'Hidden' : archived.length ? 'Archive' : imported ? 'Clean up' : 'Hidden')
  const [limit, setLimit] = useState(100)
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<Game>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [suggested, setSuggested] = useState<Set<string>>()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const cleanup = view === 'Clean up'
  const items = cleanup ? games.filter(game => suggested?.has(game.id) && !game.archived)
    : view === 'Hidden' ? hidden : archived
  const matches = items.filter(game => matchesTitle(game.title, query))
  const chosen = matches.filter(game => selected.has(game.id))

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

  useEffect(() => {
    if (!cleanup) return
    let active = true
    api<{ids: string[]}>('/api/games/cleanup').then(({ids}) => {
      if (!active) return
      const candidates = new Set(ids)
      setSuggested(candidates)
      setSelected(candidates)
    }).catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [cleanup])

  function open(next: View) {
    if (view === next) return
    setQuery('')
    setError('')
    setLimit(100)
    setSuggested(undefined)
    setView(next)
  }

  function cancel() {
    if (busy) return
    setError('')
    setDeleting(undefined)
  }

  return <div className="stack hidden-games">
    <h2 id="dialog-title">Manage games</h2>
    <div className="row hidden-views">
      <button className="btn" disabled={busy} aria-pressed={view === 'Hidden'} onClick={() => open('Hidden')}>Hidden {hidden.length}</button>
      <button className="btn" disabled={busy} aria-pressed={view === 'Archive'} onClick={() => open('Archive')}>Archive {archived.length}</button>
      {imported &&
        <button className="btn" disabled={busy} aria-pressed={cleanup} onClick={() => open('Clean up')}>Clean up</button>}
    </div>
    <p className="muted">{cleanup
      ? 'Up to 3 hours played and no activity recorded in 90 days. Uncheck games to keep them. You can restore the rest from Archive.'
      : 'Hidden and archived games stay out of sync and imports until you restore them. Restoring a game also shows its public review again.'}</p>
    {(items.length > 5 || query) && <input type="search" aria-label="Search games" placeholder="Find a game"
      value={query} onChange={event => setQuery(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }}/>}
    <div className="hidden-list" key={view}>
      {!matches.length && !error && <p className="muted" role="status">
        {cleanup && !suggested ? 'Checking games…' : query ? 'No matching games.' : cleanup ? 'No games to clean up.' :
          view === 'Hidden' ? 'No hidden games.' : 'No archived games.'}
      </p>}
      {matches.slice(0, limit).map(game => {
        const details = <>
          <span className="mini"><Cover game={game}/></span>
          <span className="hidden-title"><bdi>{game.title}</bdi>
            <span className="row muted">{game.platform} · {duration(game.minutes)}
              {cleanup && game.hidden ? ' · Hidden' : <GameStatus status={game.status}/>}</span>
          </span>
        </>
        if (cleanup) return <label key={game.id} className="row">
          <input type="checkbox" checked={selected.has(game.id)} disabled={busy}
            onChange={event => {
              const next = new Set(selected)
              if (event.target.checked) next.add(game.id)
              else next.delete(game.id)
              setSelected(next)
            }}/>
          {details}
        </label>
        return <div key={game.id} className="row">
          {details}
          <button disabled={busy} className="link push" aria-label={'Restore ' + game.title + ' on ' + game.platform}
            onClick={() => run(() => restore(game))}>Restore</button>
          {!game.archived && <button disabled={busy} className="icon-btn" title="Move to archive"
            aria-label={'Archive ' + game.title + ' on ' + game.platform}
            onClick={() => run(() => archive([game]))}><Archive size={16}/></button>}
          <button disabled={busy} className="icon-btn" title="Delete permanently"
            aria-label={'Delete ' + game.title + ' on ' + game.platform + ' permanently'}
            onClick={() => { setError(''); setDeleting(game) }}><Trash2 size={16}/></button>
        </div>
      })}
      {matches.length > limit && <button className="btn wide" onClick={() => setLimit(limit + 100)}>Show more games</button>}
    </div>
    {cleanup && !!matches.length && <div className="row">
      <button className="link" disabled={busy} onClick={() => setSelected(new Set(
        chosen.length === matches.length ? [] : matches.map(game => game.id)))}>
        {chosen.length === matches.length ? 'Deselect all' : 'Select all'}
      </button>
      <button className="btn primary push" disabled={busy || !chosen.length} onClick={() => run(async () => {
        await archive(chosen)
        open('Archive')
      })}><Archive size={16}/>Archive {chosen.length}</button>
    </div>}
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
