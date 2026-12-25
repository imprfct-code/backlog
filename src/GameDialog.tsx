import { useState, type SubmitEvent } from 'react'
import {
  ArrowLeft, ChevronDown, Clock3, ExternalLink, Globe, Heart, LockKeyhole, Pencil, PencilLine, Plus, Search, Star, Trash2, Trophy,
} from 'lucide-react'
import { catalog } from '../catalog'
import type { CatalogGame, Game, GameInput, GameTimes } from '../shared'
import { api } from './api'
import { duration, newGame } from './games'
import { PlatformSelect, StatusSelect } from './Dropdown'
import { Cover } from './ui'
import './game-dialog.css'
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
    <div className="stack game-search">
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
      <div className="results" key={term}>
        {message && <p className="muted" role="status">{message}</p>}
        {!message && !games.length && <p className="muted">Search Steam or add a game manually.</p>}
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
  times: Record<string, GameTimes>
  save: (data: GameInput, game?: Game) => Promise<void>
  remove: (games: Game[]) => void
}

function ReviewFields({game, guest}: {game: GameInput, guest: boolean}) {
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

function singleLine(title: string) {
  return title.replace(/[\r\n\u2028\u2029]+/g, ' ')
}

export function GameDialog({game, guest, hidden, initial, times, save, remove}: Props) {
  const platformLocked = !!game?.externalId && !game.detached
  const [draft, setDraft] = useState<GameInput | undefined>(game ?? initial)
  const [mode, setMode] = useState<Mode>('details')
  const [expanded, setExpanded] = useState(false)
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
      title: singleLine(value('title')),
      platform: platformLocked ? game.platform : value('platform') as GameInput['platform'],
      cover: draft.cover,
      genre: value('genre'),
      minutes: Number(data.get('hours')) * 60 + Number(data.get('minutes')),
      hours: Number(data.get('estimate')) || null,
      status: status === 'auto' ? draft.status : status as GameInput['status'],
      statusMode: status === 'auto' ? 'auto' : 'manual',
      notes: String(data.get('notes') ?? ''),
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
  const source = times[game?.title ?? initial?.title ?? draft.title]
  const activity = <>
    <fieldset className="editor-playtime">
      <legend>Time played</legend>
      <div>
        <label><input aria-label="Hours played" name="hours" type="number" min={0} max={1666666}
          defaultValue={Math.floor(draft.minutes / 60)}/>h</label>
        <label><input aria-label="Minutes played" name="minutes" type="number" min={0} max={59}
          defaultValue={draft.minutes % 60}/>m</label>
      </div>
    </fieldset>
    <label className="field">Private notes
      <textarea name="notes" placeholder="Where did you leave off?" defaultValue={draft.notes} maxLength={10000} rows={2}/>
    </label>
  </>

  return (
    <form className="stack game-editor" onSubmit={submit} aria-busy={busy}>
      {mode !== 'details' && <h2 id="dialog-title">{mode === 'review' ? reviewLabel : 'Delete review?'}</h2>}
      <div className="stack" hidden={mode !== 'details'}>
        <div className="editor-heading">
          <div className="small-cover"><Cover game={draft}/></div>
          <div>
            <div className="editor-title">
              <h2 id={mode === 'details' ? 'dialog-title' : undefined}>{draft.title || 'Game title'}</h2>
              <textarea id="editor-title" aria-label="Title" name="title" placeholder="Game title" autoFocus={!draft.title}
                rows={1} required maxLength={256} spellCheck={false} value={draft.title}
                onChange={event => {
                  const title = singleLine(event.target.value)
                  event.target.setCustomValidity(title.trim() ? '' : 'Enter a game title.')
                  setDraft({...draft, title})
                }}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    event.currentTarget.blur()
                  }
                }}/>
              <label htmlFor="editor-title" title="Edit title"><Pencil size={15}/></label>
            </div>
            {draft.genre && <p className="muted">{draft.genre}</p>}
            {source?.main ? (
              <a className="editor-estimate" href={'https://howlongtobeat.com/game/' + source.id} target="_blank"
                rel="noreferrer" title="View on HowLongToBeat">
                <Clock3 size={15}/>{duration(source.main)} main story <ExternalLink size={14}/>
              </a>
            ) : draft.hours != null && (
              <p className="editor-estimate"><Clock3 size={15}/>{duration(Math.round(draft.hours * 60))} main story</p>
            )}
            {game?.total != null && <p className="editor-trophies">
              <Trophy size={15}/>{game.earned ?? 0} of {game.total} {game.platform === 'PSN' ? 'trophies' : 'achievements'}
            </p>}
          </div>
        </div>
        <div className="pair editor-selects">
          <div className="field">Status
            <StatusSelect game={game} name="status" defaultValue={draft.statusMode === 'auto' ? 'auto' : draft.status} label="Status"/>
          </div>
          <div className="field">Platform
            <PlatformSelect name="platform" disabled={platformLocked} defaultValue={draft.platform} label="Platform"
              onChange={platform => setDraft({...draft, platform: platform as Game['platform']})}/>
          </div>
        </div>
        {game && activity}
        <div>
          <div className="editor-secondary">
            <button type="button" aria-expanded={expanded} aria-controls="editor-extra"
              onClick={() => setExpanded(!expanded)}>
              <ChevronDown size={16}/>{game ? 'More details' : 'Playtime, notes & more'}
            </button>
            {game && <div className="row review-summary">
              <button type="button" className="row link" disabled={busy} onClick={event => {
                if (event.currentTarget.form?.reportValidity()) show('review')
              }}><PencilLine size={15}/>{reviewLabel}</button>
              {game.review && <>
                <span className="row muted"><Star size={14} fill="currentColor"/>{game.review.rating}/5</span>
                <span className="row muted">
                  {game.review.isPublic && !guest ? <><Globe size={14}/>Public</> : <><LockKeyhole size={14}/>Private</>}
                </span>
              </>}
            </div>}
          </div>
          <div id="editor-extra" inert={!expanded} onInvalidCapture={() => setExpanded(true)}>
            <div className="stack">
              {!game && activity}
              <div className="pair">
                <label className="field">Genre
                  <input name="genre" placeholder="Optional" maxLength={100} value={draft.genre}
                    onChange={event => setDraft({...draft, genre: event.target.value})}/>
                </label>
                <label className="field">Your estimate (h)
                  <input type="number" name="estimate" min="0.1" max={100000} step="0.1"
                    placeholder="Optional" defaultValue={draft.hours ?? ''}
                    onChange={event => setDraft({...draft, hours: Number(event.target.value) || null})}/>
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>
      {game && mode !== 'details' && (
        <fieldset className="stack" hidden={mode === 'deleteReview'} disabled={mode === 'deleteReview'}>
          <ReviewFields game={draft} guest={guest}/>
        </fieldset>
      )}
      {mode === 'deleteReview' && <p>This permanently deletes your review and rating. Your private notes will stay.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {mode === 'details' ? (
        <div className="row editor-actions">
          {game ? (
            <button type="button" className="row" aria-label="Remove game" title="Remove game"
              disabled={busy} onClick={() => remove([game])}><Trash2 size={16}/><span>Remove</span></button>
          ) : (
            <button type="button" className="row" disabled={busy} onClick={() => {
              setError('')
              setExpanded(false)
              setDraft(undefined)
            }}><ArrowLeft size={16}/>Back</button>
          )}
          <button type="button" aria-label="Favorite" title="Favorite" className="icon-btn push"
            aria-pressed={draft.favorite} disabled={busy} onClick={() => setDraft({...draft, favorite: !draft.favorite})}>
            <Heart size={19} fill={draft.favorite ? 'currentColor' : 'none'}/>
          </button>
          <button disabled={busy} type="submit" className="btn primary">
            {!game && <Plus size={16}/>}{game ? 'Save changes' : 'Add game'}
          </button>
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
