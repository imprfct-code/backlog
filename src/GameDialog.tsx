import { useState, type SubmitEvent } from 'react'
import { ExternalLink, Heart, LockKeyhole, PencilLine, Plus, Search, Star, Trash2, Trophy } from 'lucide-react'
import { catalog } from '../catalog'
import { platforms, type CatalogGame, type Game, type GameInput, type GameTimes } from '../shared'
import { api } from './api'
import { duration, newGame } from './games'
import { Cover, StatusOptions } from './ui'
import './review.css'

type Result = Pick<CatalogGame, 'title' | 'cover' | 'appId'>

function GameSearch({select, hidden}: {select: (input: GameInput) => void, hidden: number[]}) {
  const [text, setText] = useState('')
  const [results, setResults] = useState<Result[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const term = text.trim().toLowerCase()
  const matches = catalog.filter(game => term ? game.title.toLowerCase().includes(term) : !hidden.includes(game.appId))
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
  guest: boolean
  hidden: number[]
  initial?: GameInput
  times?: GameTimes
  save: (data: GameInput, game?: Game) => Promise<void>
  remove: (games: Game[]) => void
}

function ReviewFields({game, guest}: {game: Game, guest: boolean}) {
  const [text, setText] = useState(game.review?.text ?? '')
  const [isPublic, setPublic] = useState(!guest && !!game.review?.isPublic)

  return <>
    <div className="row">
      <span className="mini"><Cover game={game}/></span>
      <p>{game.title}<br/><span className="muted">{game.platform}</span></p>
    </div>
    <fieldset className="field">
      <legend>Your rating</legend>
      <div className="review-stars">
        {[1, 2, 3, 4, 5].map(value => (
          <label key={value}>
            <input type="radio" name="rating" value={value} required defaultChecked={game.review?.rating === value}
              autoFocus={value === (game.review?.rating ?? 1)} aria-label={value + (value === 1 ? ' star' : ' stars')}/>
            <Star size={25}/>
          </label>
        ))}
      </div>
    </fieldset>
    <label className="field">
      <span className="row">Review<span className="muted push">{text.length} / 4000</span></span>
      <textarea name="review" required maxLength={4000} rows={6} placeholder="What stood out to you?"
        value={text} onChange={event => setText(event.target.value)}/>
    </label>
    {guest ? (
      <p className="muted row"><LockKeyhole size={15}/>Guest reviews stay private on this device.</p>
    ) : (
      <div className="field">
        <label className="row">
          <input type="checkbox" name="public" checked={isPublic} onChange={event => setPublic(event.target.checked)}/>
          Share in the public feed
        </label>
        <p className="muted">{isPublic
          ? 'Anyone can see your display name, game, platform, rating and review.'
          : 'Only you can see this review.'}</p>
      </div>
    )}
  </>
}

type Mode = 'details' | 'review' | 'deleteReview'

export function GameDialog({game, guest, hidden, initial, times, save, remove}: Props) {
  const [draft, setDraft] = useState<GameInput | undefined>(game ?? initial)
  const [mode, setMode] = useState<Mode>('details')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!draft) return <GameSearch select={setDraft} hidden={hidden}/>

  function show(next: Mode) {
    setError('')
    setMode(next)
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || busy) return
    const data = new FormData(event.currentTarget)
    const value = (key: string) => String(data.get(key) ?? '').trim()
    if (!value('title')) return setError('Enter a game title.')
    if (mode === 'review' && !value('review')) return setError('Write a review before saving.')
    const status = value('status')
    const input: GameInput = {
      title: value('title'),
      platform: game?.externalId ? game.platform : value('platform') as GameInput['platform'],
      cover: draft.cover,
      genre: value('genre'),
      minutes: Number(data.get('hours')) * 60 + Number(data.get('minutes')),
      hours: Number(data.get('estimate')) || null,
      status: status === 'auto' ? draft.status : status as GameInput['status'],
      statusMode: status === 'auto' ? 'auto' : 'manual',
      notes: value('notes'),
      favorite: draft.favorite,
    }
    if (mode === 'review') {
      input.review = { text: value('review'), rating: Number(data.get('rating')), isPublic: !guest && data.has('public') }
    }
    if (mode === 'deleteReview') input.review = null
    setBusy(true)
    setError('')
    try {
      await save(input, game)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes.')
    } finally {
      setBusy(false)
    }
  }

  const reviewLabel = game?.review ? 'Edit review' : 'Write review'
  const title = game ? 'Game details' : 'Add to library'

  return (
    <form className="stack game-editor" onSubmit={submit} aria-busy={busy}>
      <h2 id="dialog-title">{mode === 'details' ? title : mode === 'review' ? reviewLabel : 'Delete review?'}</h2>
      <div className="stack" hidden={mode !== 'details'}>
        <div className="details">
          <div className="small-cover"><Cover game={draft}/></div>
          <div className="stack">
            <label className="field">Title
              <input name="title" required pattern=".*\S.*" maxLength={256} defaultValue={draft.title}/>
            </label>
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
                defaultValue={Math.floor(draft.minutes / 60)}/>h
              <input aria-label="Minutes played" name="minutes" type="number" min={0} max={59}
                defaultValue={draft.minutes % 60}/>m
            </div>
          </fieldset>
          <label className="field">Your estimate (h)
            <input type="number" name="estimate" min="0.1" max={100000} step="0.1"
              placeholder="Optional" defaultValue={draft.hours ?? ''}/>
          </label>
        </div>
        {times && <p className="row muted story-estimate">
          Main Story · {times.main ? duration(times.main) : 'Unknown'}
          <a className="row link push" href={'https://howlongtobeat.com/game/' + times.id} target="_blank" rel="noreferrer">
            HowLongToBeat <ExternalLink size={13}/>
          </a>
        </p>}
        {game?.total != null && <p className="row"><Trophy size={15}/>{game.earned ?? 0} of {game.total} {game.platform === 'PSN' ? 'trophies' : 'achievements'}</p>}
        <label className="field">Private notes
          <textarea name="notes" placeholder="Where did you leave off?" defaultValue={draft.notes} maxLength={10000} rows={2}/>
        </label>
        {game && <div className="row review-summary">
          <button type="button" className="row link" disabled={busy} onClick={event => {
            if (event.currentTarget.form?.reportValidity()) show('review')
          }}><PencilLine size={15}/>{reviewLabel}</button>
          {game.review && <span className="row muted push">
            <Star size={14} fill="currentColor"/>{game.review.rating}/5 · {game.review.isPublic && !guest ? 'Public' : 'Private'}
          </span>}
        </div>}
      </div>
      {game && mode !== 'details' && (
        <fieldset className="stack" hidden={mode === 'deleteReview'} disabled={mode === 'deleteReview'}>
          <ReviewFields game={game} guest={guest}/>
        </fieldset>
      )}
      {mode === 'deleteReview' && <p>This permanently deletes your review and rating. Your private notes will stay.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {mode === 'details' ? (
        <div className="row">
          {game && <button type="button" aria-label="Remove game" title="Remove game" className="btn square"
            disabled={busy} onClick={() => remove([game])}><Trash2 size={17}/></button>}
          <button type="button" aria-label="Favorite" className="btn square" aria-pressed={draft.favorite}
            disabled={busy} onClick={() => setDraft({...draft, favorite: !draft.favorite})}>
            <Heart size={17} fill={draft.favorite ? 'currentColor' : 'none'}/>
          </button>
          {!game && <button className="link" type="button" disabled={busy} onClick={() => setDraft(undefined)}>Back</button>}
          <button disabled={busy} type="submit" className="btn primary push">{game ? 'Save changes' : 'Add game'}</button>
        </div>
      ) : (
        <div className="row" key={mode}>
          {mode === 'review' && game?.review && <button type="button" className="btn square" aria-label="Delete review"
            title="Delete review" disabled={busy} onClick={() => show('deleteReview')}><Trash2 size={16}/></button>}
          <button type="button" className="btn" disabled={busy} autoFocus={mode === 'deleteReview'}
            onClick={() => show(mode === 'review' ? 'details' : 'review')}>Cancel</button>
          {mode === 'review'
            ? <button type="submit" className="btn primary push" disabled={busy}>Save review</button>
            : <button type="submit" className="btn danger push" disabled={busy}>Delete review</button>}
        </div>
      )}
    </form>
  )
}
