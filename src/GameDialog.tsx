import { useState, type SubmitEvent } from 'react'
import { Heart, Plus, Search, Trash2, Trophy } from 'lucide-react'
import { catalog } from '../catalog'
import { platforms, type CatalogGame, type Game, type GameInput } from '../shared'
import { api } from './api'
import { newGame } from './games'
import { Cover, StatusOptions } from './ui'

type Result = Pick<CatalogGame, 'title' | 'cover' | 'appId'>

function GameSearch({select}: {select: (input: GameInput) => void}) {
  const [text, setText] = useState('')
  const [results, setResults] = useState<Result[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const term = text.trim().toLowerCase()
  const matches = catalog.filter(game => game.title.toLowerCase().includes(term))
  const games = [...matches, ...results.filter(result => !matches.some(match => match.appId === result.appId))]

  async function search(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!term || busy) return
    setBusy(true)
    setMessage('')
    try {
      const data = await api<{games: Result[]}>('/api/search?q=' + encodeURIComponent(term))
      setResults(data.games)
      if (!data.games.length) setMessage('No results from Steam.')
    } catch (error) {
      setMessage((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <h2 id="dialog-title">Add a game</h2>
      <form className="row" onSubmit={search}>
        <input aria-label="Game title" placeholder="Search by title" maxLength={100} autoFocus
          readOnly={busy} value={text} onChange={event => {
            setText(event.target.value)
            setResults([])
            setMessage('')
          }}/>
        <button className="btn" disabled={busy || !term}><Search size={15}/>{busy ? 'Searching…' : 'Search Steam'}</button>
      </form>
      {message && <p className="muted" role="status">{message}</p>}
      <div className="results" key={term}>
        {games.map(entry => (
          <button key={entry.appId} onClick={() => select(newGame(catalog.find(g => g.appId === entry.appId) ?? entry))}>
            <span className="mini"><Cover game={entry}/></span>
            {entry.title}<Plus size={15}/>
          </button>
        ))}
      </div>
      <button className="btn" onClick={() => select(newGame({ title: text.trim() }))}>Add manually</button>
    </div>
  )
}

type Props = {
  game?: Game
  save: (data: GameInput, game?: Game) => Promise<void>
  remove: (game: Game) => Promise<void>
}

export function GameDialog({game, save, remove}: Props) {
  const [draft, setDraft] = useState<GameInput | undefined>(game)
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!draft) return <GameSearch select={setDraft}/>

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft) return
    setBusy(true)
    try {
      if (deleting && game) {
        await remove(game)
      } else {
        const data = new FormData(event.currentTarget)
        const value = (key: string) => String(data.get(key) ?? '').trim()
        if (!value('title')) throw new Error('Enter a game title.')
        await save({
          title: value('title'),
          platform: game?.externalId ? game.platform : value('platform') as GameInput['platform'],
          cover: draft.cover,
          genre: value('genre'),
          minutes: Number(data.get('hours')) * 60 + Number(data.get('minutes')),
          hours: Number(data.get('estimate')) || null,
          status: value('status') === 'auto' ? draft.status : value('status') as GameInput['status'],
          statusMode: value('status') === 'auto' ? 'auto' : 'manual',
          notes: value('notes'),
          favorite: draft.favorite,
        }, game)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <h2 id="dialog-title">{game ? 'Game details' : 'Add to library'}</h2>
      <div className="details">
        <div className="small-cover"><Cover game={draft}/></div>
        <div className="stack">
          <label className="field">Title<input name="title" required maxLength={256} defaultValue={draft.title}/></label>
          <label className="field">Status
            <select name="status" defaultValue={draft.statusMode === 'auto' ? 'auto' : draft.status}>
              <StatusOptions game={game}/>
            </select>
          </label>
        </div>
      </div>
      <div className="pair">
        <label className="field">Platform
          <select name="platform" disabled={!!game?.externalId} defaultValue={draft.platform}>
            {platforms.map(platform => <option key={platform}>{platform}</option>)}
          </select>
        </label>
        <label className="field">Genre<input name="genre" placeholder="Optional" maxLength={100} defaultValue={draft.genre}/></label>
      </div>
      <div className="pair">
        <fieldset className="field">
          <legend>Time played</legend>
          <div className="played">
            <input aria-label="Hours played" name="hours" type="number" min={0} max={1666666}
              defaultValue={Math.floor(draft.minutes / 60)} />h
            <input aria-label="Minutes played" name="minutes" type="number" min={0} max={59}
              defaultValue={draft.minutes % 60}/>m
          </div>
        </fieldset>
        <label className="field">Story length (hours)
          <input type="number" name="estimate" min="0.1" max={100000} step="0.1"
            placeholder="Unknown" defaultValue={draft.hours ?? ''}/>
        </label>
      </div>
      {game?.total != null && <p className="row"><Trophy size={15}/>{game.earned ?? 0} of {game.total} {game.platform === 'PSN' ? 'trophies' : 'achievements'}</p>}
      <label className="field">Notes
        <textarea name="notes" placeholder="Where did you leave off?" defaultValue={draft.notes} maxLength={10000} rows={2}/>
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      {deleting ? (
        <>
          <p>Remove this game and its progress from your library?</p>
          <div className="row">
            <button type="button" className="btn" onClick={() => setDeleting(false)}>Cancel</button>
            <button className="btn danger" disabled={busy}>Confirm removal</button>
          </div>
        </>
      ) : (
        <div className="row">
          {game && <button type="button" aria-label="Remove game" title="Remove game" className="btn square"
            onClick={() => setDeleting(true)}><Trash2 size={17}/></button>}
          <button type="button" aria-label="Favorite" className="btn square" aria-pressed={draft.favorite}
            onClick={() => setDraft({...draft, favorite: !draft.favorite})}>
            <Heart size={17} fill={draft.favorite ? 'currentColor' : 'none'}/>
          </button>
          {!game && <button className="link" type="button" onClick={() => setDraft(undefined)}>Back</button>}
          <button disabled={busy} type="submit" className="btn primary push">{game ? 'Save changes' : 'Add game'}</button>
        </div>
      )}
    </form>
  )
}
