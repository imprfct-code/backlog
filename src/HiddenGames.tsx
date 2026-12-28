import { Skeleton } from './Skeleton'
import { useEffect, useState } from 'react'
import { Archive, Trash2 } from 'lucide-react'
import type { Game } from '../shared'
import { api } from './api'
import { Cover, GameStatus, Modal } from './ui'
import { duration, matchesTitle } from './games'
import './hidden-games.css'

type Props = {
  games: Game[]
  cleanUp: boolean
  restore: (game: Game) => Promise<void>
  archive: (games: Game[]) => Promise<void>
  remove: (game: Game) => Promise<void>
}

export default function HiddenGames({games, cleanUp: cleanup, restore, remove, archive}: Props) {
  const [limit, setLimit] = useState(100)
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<Game>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [suggested, setSuggested] = useState<Set<string>>()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const imported = games.some(game => game.externalId)
  const items = games.filter(game => cleanup ? !game.hidden && suggested?.has(game.id) : game.hidden)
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
    if (!cleanup || !imported) return
    let active = true
    api<{ids: string[]}>('/api/games/cleanup').then(({ids}) => {
      if (!active) return
      const candidates = new Set(ids)
      setSuggested(candidates)
      setSelected(candidates)
    }).catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [cleanup, imported])

  function cancel() {
    if (busy) return
    setError('')
    setDeleting(undefined)
  }

  return <div className="stack hidden-games">
    <h2 id="dialog-title">{cleanup ? 'Clean up library' : 'Archive'}</h2>
    <p className="muted">{cleanup
      ? 'Imports with up to 3 hours played and no recorded activity in 90 days. Uncheck any you want to keep. You can restore games from Archive.'
      : 'These games stay out of your library until you restore them. Restoring a game also shows its public review again.'}</p>
    {(items.length > 5 || query) && <input type="search" aria-label="Search games" placeholder="Find a game"
      value={query} onChange={event => setQuery(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }}/>}
    <div className="hidden-list">
      {cleanup && imported && !suggested && !error ? <Skeleton view="rows"/> :
        !matches.length && !error && <p className="muted" role="status">
        {query ? 'No matching games.' : cleanup ? 'No games to clean up.' :
          'No archived games.'}
      </p>}
      {matches.slice(0, limit).map(game => {
        const details = <>
          <span className="mini"><Cover game={game}/></span>
          <span className="hidden-title"><bdi>{game.title}</bdi>
            <span className="row muted">{game.platform} · {duration(game.minutes)}
              <GameStatus status={game.status}/></span>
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
          <button disabled={busy} className="icon-btn" title="Delete permanently"
            aria-label={'Delete ' + game.title + ' on ' + game.platform + ' permanently'}
            onClick={() => { setError(''); setDeleting(game) }}><Trash2 size={16}/></button>
        </div>
      })}
      {matches.length > limit && <button className="btn wide" onClick={() => setLimit(limit + 100)}>Show more games</button>}
    </div>
    {cleanup && !!matches.length && <div className="row cleanup-actions">
      <button className="link" disabled={busy} onClick={() => {
        const next = new Set(selected)
        for (const game of matches) {
          if (chosen.length === matches.length) next.delete(game.id)
          else next.add(game.id)
        }
        setSelected(next)
      }}>
        {chosen.length === matches.length ? 'Deselect all' : 'Select all'}
      </button>
      <button className="btn primary push" disabled={busy || !chosen.length} onClick={() => run(() => archive(chosen))}><Archive size={16}/>Archive {chosen.length} {chosen.length === 1 ? 'game' : 'games'}</button>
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
