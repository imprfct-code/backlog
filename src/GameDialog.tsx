import { useMemo, useState, type ReactNode, type SubmitEvent } from 'react'
import {
  ArrowLeft, Bookmark, ChevronDown, Clock3, ExternalLink, EyeOff, Globe, Infinity as InfinityIcon, LockKeyhole, Pencil, PencilLine, Plus, Search, Star, Trash2, Trophy,
} from 'lucide-react'
import { catalog } from '../catalog'
import type { Game, GameInput, GameTimes } from '../shared'
import { upcoming } from '../upcoming'
import { lookup, sameGame, type Wish } from '../wishlist'
import { api } from './api'
import { duration, newGame } from './games'
import { PlatformSelect, StatusSelect } from './Dropdown'
import { Cover, FavoriteHeart, tiltCover } from './ui'
import './game-dialog.css'
import './review.css'

type Result = Wish & {appId: number}
const localGames: Result[] = [...catalog, ...upcoming]

type HiddenProps = {
  hiddenGames: Game[]
  showHidden: () => void
  restore: (game: Game) => Promise<void>
}

function GameSearch({select, hidden, hiddenGames, showHidden, restore, bookmark}: HiddenProps & {
  select: (input: GameInput & Wish) => void
  hidden: number[]
  bookmark: (wish: Wish) => ReactNode
}) {
  const [text, setText] = useState('')
  const [results, setResults] = useState<Result[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const term = text.trim().toLowerCase()
  const matches = localGames.filter(game => term ? game.title.toLowerCase().includes(term) : !hidden.includes(game.appId))
  const candidates = [...matches, ...results.filter(result => !matches.some(match => match.appId === result.appId))]
  const matching = lookup(candidates)
  const restorable = term ? hiddenGames.filter(game => game.title.toLowerCase().includes(term) || matching(game)) : []
  const isHidden = lookup(restorable)
  const games = candidates.filter(entry => !isHidden(entry))

  async function search(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!term || busy) return
    setBusy(true)
    setMessage('')
    try {
      const data = await api<{games: Result[]}>('/api/search?q=' + encodeURIComponent(term))
      setResults(data.games.map(result => localGames.find(entry => entry.appId === result.appId) ?? result))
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
        {restorable.map(game => <button key={game.id} disabled={busy} onClick={async () => {
          setBusy(true)
          try { await restore(game) }
          catch (error) { setMessage((error as Error).message) }
          finally { setBusy(false) }
        }}>
          <span className="mini"><Cover game={game}/></span>
          <span className="restore-title">{game.title}<br/><span className="muted">{game.platform}</span></span>
          <span className="link push">Restore</span>
        </button>)}
        {!message && !restorable.length && !games.length && <p className="muted">Search Steam or add a game manually.</p>}
        {games.map(entry => (
          <div className="search-game" key={entry.appId}>
            <button onClick={() => select({...newGame(entry), appId: entry.appId, release: entry.release})}>
              <span className="mini"><Cover game={entry}/></span>
              {entry.title}<Plus size={15}/>
            </button>
            {bookmark(entry)}
          </div>
        ))}
      </div>
      <div className="row search-actions">
        {hiddenGames.length > 0 && <button className="row link" onClick={showHidden}>
          <EyeOff size={16}/>Hidden games ({hiddenGames.length})
        </button>}
        <button className="btn" onClick={() => select(newGame({ title: text.trim() }))}>Add manually</button>
      </div>
    </div>
  )
}

type Props = HiddenProps & {
  game?: Game
  games: Game[]
  wishlist: Wish[]
  changeWish: (wish: Wish, add: boolean) => Promise<void>
  update: (game: Game, changes: Partial<GameInput>) => Promise<void>
  close: () => void
  guest: boolean
  hidden: number[]
  initial?: GameInput
  times: Record<string, GameTimes>
  save: (data: GameInput, game?: Game) => Promise<void>
  hide: (game: Game, changes?: Partial<GameInput>) => Promise<void>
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

function readDetails(data: FormData) {
  return {
    title: singleLine(String(data.get('title') ?? '').trim()),
    genre: String(data.get('genre') ?? '').trim(),
    minutes: Number(data.get('hours')) * 60 + Number(data.get('minutes')),
    hours: Number(data.get('estimate')) || null,
    notes: String(data.get('notes') ?? ''),
  }
}

export default function GameDialog({game, games, guest, hidden, initial, times, save, update, hide, close, wishlist, changeWish, hiddenGames, showHidden, restore}: Props) {
  const platformLocked = !!game?.externalId && !game.detached
  const owned = useMemo(() => game ? null : lookup(games), [games, game])
  const savedWish = useMemo(() => game ? null : lookup(wishlist), [wishlist, game])
  const [draft, setDraft] = useState<(GameInput & Wish) | undefined>(game ?? initial)
  const [mode, setMode] = useState<Mode>('details')
  const [expanded, setExpanded] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Partial<GameInput>>()
  const [error, setError] = useState('')

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes.')
    } finally {
      setBusy(false)
      setPending(undefined)
    }
  }

  function bookmark({title, cover, appId, genre, release}: Wish) {
    const wish = {title: title.trim(), cover, appId, genre, release}
    if (!wish.title || owned?.(wish)) return null
    const saved = savedWish?.(wish)
    const label = saved ? 'Remove from wishlist' : 'Add to wishlist'
    return (
      <button type="button" className="icon-btn wish-toggle" disabled={busy} title={label}
        aria-label={label + ' for ' + title} aria-pressed={!!saved}
        onClick={() => run(() => changeWish(saved ?? wish, !saved))}>
        <Bookmark size={18} fill={saved ? 'currentColor' : 'none'}/>
      </button>
    )
  }

  if (!draft) return <>
    <GameSearch select={entry => { setError(''); setDraft(entry) }} hidden={hidden} bookmark={bookmark}
      hiddenGames={hiddenGames} showHidden={showHidden} restore={restore}/>
    {error && <p className="error" role="alert">{error}</p>}
  </>

  const current = {...(game ?? draft), ...pending}
  function quickEdit(changes: Partial<GameInput>) {
    if (busy) return
    if (!game) return setDraft(previous => previous && {...previous, ...changes})
    setPending(changes)
    void run(() => update(game, changes))
  }

  function show(next: Mode) {
    setError('')
    setMode(next)
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || busy) return
    if (game && mode === 'details' && !dirty) return close()
    const data = new FormData(event.currentTarget)
    const input: GameInput = {
      ...readDetails(data),
      platform: current.platform,
      cover: draft.cover,
      status: current.status,
      statusMode: current.statusMode,
      favorite: current.favorite,
    }
    if (!input.title) return setError('Enter a game title.')
    if (mode === 'review') {
      const text = String(data.get('review') ?? '').trim()
      if (!text) return setError('Write a review before saving.')
      input.review = {text, rating: Number(data.get('rating')), isPublic: !guest && data.has('public')}
    }
    if (mode === 'deleteReview') input.review = null
    if (game && mode !== 'details' && dirty) {
      void run(async () => {
        await update(game, {review: input.review})
        show('details')
      })
      return
    }
    void run(() => save(input, game))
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
    <form className="stack game-editor" onSubmit={submit} aria-busy={busy} onChange={event => {
      if (!game || mode !== 'details') return
      const details = readDetails(new FormData(event.currentTarget))
      setDirty(details.title !== game.title || details.genre !== game.genre || details.notes !== game.notes ||
        details.hours !== game.hours || details.minutes !== game.minutes)
    }}>
      {mode !== 'details' && <h2 id="dialog-title">{mode === 'review' ? reviewLabel : 'Delete review?'}</h2>}
      <div className="stack" hidden={mode !== 'details'}>
        <div className="editor-heading">
          <div className="small-cover" onPointerMove={tiltCover}><Cover game={draft}/></div>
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
            {current.status === 'Continuous' ? (
              <p className="editor-estimate"><InfinityIcon size={17}/>No finish date or play plan</p>
            ) : source?.main ? (
              <a className="editor-estimate" href={'https://howlongtobeat.com/game/' + source.id} target="_blank"
                rel="noreferrer" title="View on HowLongToBeat">
                <Clock3 size={15}/>{duration(source.main)} main story <ExternalLink size={14}/>
              </a>
            ) : draft.hours != null && (
              <p className="editor-estimate"><Clock3 size={15}/>{duration(Math.round(draft.hours * 60))} main story</p>
            )}
            {game?.total != null && <p className="editor-trophies">
              <Trophy size={15}/>{game.earned ?? 0} of {game.total} {current.platform === 'PSN' ? 'trophies' : 'achievements'}
            </p>}
          </div>
        </div>
        <div className="pair editor-selects">
          <div className="field">Status
            <StatusSelect game={game} disabled={busy} label="Status"
              value={current.statusMode === 'auto' ? 'auto' : current.status}
              onChange={status => quickEdit(status === 'auto' ? {statusMode: 'auto'} :
                {statusMode: 'manual', status: status as Game['status']})}/>
          </div>
          <div className="field">Platform
            <PlatformSelect disabled={platformLocked || busy} value={current.platform} label="Platform"
              onChange={platform => quickEdit({platform: platform as Game['platform']})}/>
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
                <label className="field" hidden={current.status === 'Continuous'}>Your estimate (h)
                  <input type="number" name="estimate" min="0.1" max={100000} step="0.1" readOnly={current.status === 'Continuous'}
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
          <ReviewFields game={game} guest={guest}/>
        </fieldset>
      )}
      {mode === 'deleteReview' && <p>This permanently deletes your review and rating. Your private notes will stay.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {mode === 'details' ? (
        <div className="row editor-actions">
          {game ? (
            <button type="button" className="row" aria-label="Hide game" title="Hide game" disabled={busy}
              onClick={event => {
                const form = event.currentTarget.form
                if (!form?.reportValidity()) return
                const changes = dirty ? readDetails(new FormData(form)) : undefined
                if (changes && !changes.title) return setError('Enter a game title.')
                void run(() => hide(game, changes))
              }}><EyeOff size={16}/><span>Hide</span></button>
          ) : (
            <button type="button" className="row" disabled={busy} onClick={() => {
              setError('')
              setExpanded(false)
              setDraft(undefined)
            }}><ArrowLeft size={16}/>Back</button>
          )}
          <div className="row push editor-toggles">
            {!game && bookmark(localGames.find(entry => sameGame(entry, draft)) ?? draft)}
            <button type="button" aria-label="Favorite" title="Favorite" className="icon-btn"
              aria-pressed={current.favorite} disabled={busy} onClick={() => quickEdit({favorite: !current.favorite})}>
              <FavoriteHeart active={current.favorite} size={19}/>
            </button>
          </div>
          <button disabled={busy} type="submit" className="btn primary">
            {!game && <Plus size={16}/>}{!game ? 'Add game' : dirty ? 'Save changes' : 'Done'}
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
