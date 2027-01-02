import { Skeleton } from './Skeleton'
import { useEffect, useMemo, useState, type ReactNode, type RefObject, type SubmitEvent } from 'react'
import {
  Archive, ArrowLeft, Bookmark, ChevronDown, Clock3, ExternalLink, Globe, Infinity as InfinityIcon, ListPlus, LockKeyhole, Pencil, PencilLine, Plus, Search, Star, Trash2, Trophy, X,
} from 'lucide-react'
import { catalog } from '../catalog'
import { platforms, type Game, type GameChanges, type GameInput, type GameTimes } from '../shared'
import { upcoming } from '../upcoming'
import { lookup, sameGame, type Wish } from '../wishlist'
import type { Source } from './Connections'
import { duration, gameEstimate, matchesTitle, newGame } from './games'
import { PixelIcon } from './PixelIcon'
import { GameInfo } from './GameInfo'
import { Dropdown, PlatformSelect, StatusSelect } from './Dropdown'
import { searchStore, StorePicker } from './StoreSearch'
import { Cover, FavoriteHeart, Modal, MoreButton, tiltCover } from './ui'
import type { Lists } from './useLists'
import './game-dialog.css'
import './review.css'

const localGames: (Wish & {appId: number})[] = [...catalog, ...upcoming]

type SearchProps = {
  games: Game[]
  edit: (game: Game) => void
  hidden: number[]
  hiddenGames: Game[]
  showHidden: () => void
  restore: (game: Game) => Promise<void>
}

function GameSearch({select, hidden, games, hiddenGames, showHidden, restore, edit, bookmark}: SearchProps & {
  select: (input: GameInput & Wish) => void
  bookmark: (wish: Wish) => ReactNode
}) {
  const [text, setText] = useState('')
  const [store, setStore] = useState<Source>('Steam')
  const [results, setResults] = useState<Wish[]>([])
  const [shown, setShown] = useState(50)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const term = text.trim().toLowerCase()
  const matches = store === 'PSN' ? [] : localGames.filter(game => term ? matchesTitle(game.title, term) : !hidden.includes(game.appId))
  const candidates = [...results, ...matches.filter(game => !results.some(result => game.appId === result.appId))]
  const matching = lookup(candidates)
  const library = games.filter(game => (term && matchesTitle(game.title, term)) || matching(game))
  const owned = lookup(library)
  const inStore = store === 'PSN' ? lookup(library.filter(game => game.platform === store)) : owned
  const available = candidates.filter(entry => !inStore(entry))
  const entries = term && !results.length
    ? [...library, ...available]
    : [...available, ...library.filter(game => term || !game.hidden)]

  function changeQuery(value: string) {
    setText(value)
    setResults([])
    setShown(50)
    setMessage('')
  }

  function addCopy(game: Game) {
    const used = new Set(games.filter(item => sameGame(item, game)).map(item => item.platform))
    const platform = used.has(store) ? platforms.find(option => !used.has(option)) : store
    if (!platform) return setMessage('You already have this game on every platform.')
    const {title, cover, hours, genre} = game
    select(newGame({title, cover, hours: hours ?? undefined, genre}, platform))
  }

  async function open(game: Game) {
    if (!game.hidden) return edit(game)
    setBusy(true)
    try { await restore(game) }
    catch (error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }

  async function search(platform: Source) {
    if (busy) return
    if (platform !== store) {
      setStore(platform)
      changeQuery(text)
    }
    if (!term) return
    setBusy(true)
    setMessage('')
    try {
      const games = await searchStore(term, platform)
      setResults(games.map(result => {
        const local = localGames.find(entry => entry.appId === result.appId)
        return local ? {...local, release: result.release} : result
      }))
      if (!games.length) setMessage('No results from ' + platform + '.')
    } catch (error) {
      setMessage((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack game-search">
      <div className="row search-heading">
        <h2 id="dialog-title">Add a game</h2>
        <StorePicker value={store} onChange={search} disabled={busy}/>
      </div>
      <form className="game-lookup" role="search" onSubmit={event => { event.preventDefault(); void search(store) }}>
        <div className="search">
          <Search size={16}/>
          <input aria-label="Game title" placeholder="Game title" maxLength={100} autoFocus
            enterKeyHint="search" readOnly={busy} value={text} onChange={event => changeQuery(event.target.value)}/>
          {text && <button type="button" aria-label="Clear search" disabled={busy} onClick={event => {
            changeQuery('')
            event.currentTarget.form?.querySelector('input')?.focus()
          }}><X size={16}/></button>}
        </div>
        <button className="btn" disabled={busy || !term}>
          Search {store}
        </button>
      </form>
      <div className="results" key={store + term}>
        {busy && <Skeleton view="rows"/>}
        {message && <p className="muted" role="status">{message}</p>}
        {entries.slice(0, shown).map(entry => 'id' in entry ? (
          <div className="search-game" key={entry.id}>
            <button disabled={busy} onClick={() => open(entry)}
              aria-label={(entry.hidden ? 'Restore ' : 'Open ') + entry.title + ' on ' + entry.platform}>
              <span className="mini"><Cover game={entry}/></span>
              <span>{entry.title}<span className="muted meta"><span>{entry.platform}</span><span>{entry.hidden ? 'Archived' : 'In library'}</span></span></span>
              <span className="link push">{entry.hidden ? 'Restore' : 'Open'}</span>
            </button>
            <button className="icon-btn" disabled={busy} title="Add on another platform"
              aria-label={'Add ' + entry.title + ' on another platform'} onClick={() => addCopy(entry)}><Plus size={18}/></button>
          </div>
        ) : (
          <div className="search-game" key={entry.appId ?? entry.title}>
            <button aria-label={'Add ' + entry.title} disabled={busy}
              onClick={() => select({...newGame(entry, store), appId: entry.appId, release: entry.release})}>
              <span className="mini"><Cover game={entry}/></span>
              <span>{entry.title}{(entry.genre || entry.platform) && <span className="muted">{entry.genre || entry.platform}</span>}</span>
              <Plus size={17}/>
            </button>
            {!owned(entry) && bookmark(entry)}
          </div>
        ))}
        {entries.length > shown && <MoreButton onClick={() => setShown(shown + 50)}/>}
      </div>
      <div className="row search-actions">
        {hiddenGames.length > 0 && <button className="row link" onClick={showHidden}>
          <Archive size={16}/>Archive ({hiddenGames.length})
        </button>}
        <button className="btn" onClick={() => select(newGame({ title: text.trim() }, store))}>
          <PencilLine size={16}/>Add manually
        </button>
      </div>
    </div>
  )
}

type Props = SearchProps & {
  game?: Game
  start: (game: Game) => Promise<void>
  lists: Lists
  wishlist: Wish[]
  changeWish: (wish: Wish, add: boolean) => Promise<void>
  update: (game: Game, changes: GameChanges) => Promise<void>
  confirmDismiss: RefObject<(() => void) | null>
  close: () => void
  guest: boolean
  initial?: GameInput & Wish
  times: Record<string, GameTimes>
  save: (data: GameInput, listId?: string) => Promise<void>
  saved: () => void
  hide: (game: Game, changes?: GameChanges) => Promise<void>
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

function changedDetails(game: GameInput, details: ReturnType<typeof readDetails>) {
  const changes: Partial<GameInput> = {}
  if (details.title !== game.title) changes.title = details.title
  if (details.genre !== game.genre) changes.genre = details.genre
  if (details.notes !== game.notes) changes.notes = details.notes
  if (details.minutes !== game.minutes) changes.minutes = details.minutes
  if (details.hours !== game.hours) changes.hours = details.hours
  return Object.keys(changes).length ? changes : undefined
}

export default function GameDialog({game, games, start, lists, guest, hidden, initial, times, save, saved, edit, update, hide, close, confirmDismiss,
  wishlist, changeWish, hiddenGames, showHidden, restore}: Props) {
  const [preview, setPreview] = useState(!!(game || initial))
  const platformLocked = !!game?.externalId && !game.detached
  const savedWish = useMemo(() => game ? null : lookup(wishlist), [wishlist, game])
  const [draft, setDraft] = useState<(GameInput & Wish) | undefined>(game ?? initial)
  const [original, setOriginal] = useState<GameInput | undefined>(game ?? initial)
  const [mode, setMode] = useState<Mode>('details')
  const [expanded, setExpanded] = useState(false)
  const [edits, setEdits] = useState<Partial<GameInput>>()
  const [session, setSession] = useState<number>()
  const [reviewDirty, setReviewDirty] = useState(false)
  const [listId, setListId] = useState(lists.active && !lists.active.list.rules ? lists.active.list.id : '')
  const manual = lists.views.filter(view => !view.list.rules)
  const [discard, setDiscard] = useState<() => void>()
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Partial<GameInput>>()
  const [error, setError] = useState('')
  const dirty = !!edits || !!session || (!game && !!draft && !!original &&
    (draft.platform !== original.platform || draft.favorite !== original.favorite ||
      draft.status !== original.status || draft.statusMode !== original.statusMode))
  const unsaved = dirty || reviewDirty

  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    confirmDismiss.current = () => setDiscard(() => close)
    window.addEventListener('beforeunload', warn)
    return () => {
      confirmDismiss.current = null
      window.removeEventListener('beforeunload', warn)
    }
  }, [unsaved, confirmDismiss, close])

  function leave(action: () => void, confirm = unsaved) {
    if (confirm) setDiscard(() => action)
    else action()
  }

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

  function bookmark({title, cover, appId, psnId, platform, genre, release}: Wish) {
    const wish = {title: title.trim(), cover, appId, psnId, platform, genre, release}
    if (!wish.title) return null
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
    <GameSearch select={entry => { setError(''); setOriginal(entry); setDraft(entry) }} hidden={hidden} bookmark={bookmark}
      games={games} edit={edit} hiddenGames={hiddenGames} showHidden={showHidden} restore={restore}/>
    {error && <p className="error" role="alert">{error}</p>}
  </>

  const current = {...(game ?? draft), ...pending}
  const copies = game ? [] : games.filter(item => sameGame(item, draft))
  const duplicate = copies.find(item => item.platform === current.platform)
  const changes = session ? {...edits, addMinutes: session} : edits

  function quickEdit(changes: Partial<GameInput>) {
    if (busy) return
    if (!game) return setDraft(previous => previous && {...previous, ...changes})
    setPending(changes)
    void run(() => update(game, changes))
  }

  function show(next: Mode) {
    if (next === 'details') setReviewDirty(false)
    setError('')
    setMode(next)
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || busy || duplicate) return
    const data = new FormData(event.currentTarget)
    if (game && mode !== 'details') {
      const text = String(data.get('review') ?? '').trim()
      if (mode === 'review' && !text) return setError('Write a review before saving.')
      const review = mode === 'deleteReview' ? null : {
        text, rating: Number(data.get('rating')), isPublic: !guest && data.has('public'),
      }
      return void run(async () => {
        await update(game, {review})
        if (dirty) show('details')
        else saved()
      })
    }
    const details = readDetails(data)
    if (!details.title) return setError('Enter a game title.')
    if (game) {
      if (!changes) return close()
      return void run(async () => {
        await update(game, changes)
        saved()
      })
    }
    void run(() => save({
      ...details,
      platform: current.platform,
      cover: current.cover,
      status: current.status,
      statusMode: current.statusMode,
      favorite: current.favorite,
    }, listId || undefined))
  }

  const reviewLabel = game?.review ? 'Edit review' : 'Write review'
  const estimate = gameEstimate(draft, times[draft.title])
  if (preview && !game) {
    return <GameInfo game={draft} times={times[draft.title]}>
      <div className="row info-actions">
        <button className="btn primary" onClick={() => setPreview(false)}><Plus size={16}/>Add to library</button>
        {bookmark(draft)}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </GameInfo>
  }
  if (preview && game) {
    const playing = game.status === 'Playing' || game.status === 'Continuous'
    const notes = <>
      {game.notes && <p className="info-notes" dir="auto"><b>Private notes</b>{game.notes}</p>}
      {game.review && <p className="info-notes" dir="auto"><b>Your review</b>{game.review.text}</p>}
    </>
    const progress = <>
      {!!game.minutes && <span>{duration(game.minutes)} played</span>}
      {!!game.total && <span className="row"><Trophy size={15}/>{game.earned ?? 0}/{game.total}</span>}
      {game.review && <span className="row"><Star size={15} fill="currentColor"/>{game.review.rating}/5</span>}
    </>
    return <GameInfo game={game} status={game.status} progress={progress} times={times[game.title]} notes={notes}>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row info-actions">
        <button className="btn primary" disabled={busy} onClick={() => {
          if (!playing) return void run(() => start(game))
          setSession(30)
          setPreview(false)
        }}>{playing ? <><Clock3 size={16}/>Log time</> :
          <><PixelIcon name="cursor"/>{game.status === 'Beaten' ? 'Play again' : game.status === 'Paused' ? 'Resume playing' : 'Start playing'}</>}</button>
        <button className="btn" disabled={busy} onClick={() => setPreview(false)}><PixelIcon name="pencil" size={14}/>Edit game</button>
        <button className="btn square favorite" title="Favorite" aria-label="Favorite" aria-pressed={current.favorite} disabled={busy}
          onClick={() => quickEdit({favorite: !current.favorite})}><FavoriteHeart active={current.favorite}/></button>
      </div>
    </GameInfo>
  }

  const activity = <>
    <fieldset className="editor-playtime">
      <legend>{session === undefined ? 'Time played' : 'Add time'}</legend>
      {game && edits?.minutes === undefined && <button type="button" className="link" disabled={busy}
        onClick={() => setSession(session === undefined ? 30 : undefined)}>
        {session === undefined ? '+ Log time' : 'Cancel'}
      </button>}
      <div hidden={session !== undefined}>
        <label><input aria-label="Hours played" name="hours" type="number" inputMode="numeric" min={0} max={1666666}
          defaultValue={Math.floor(draft.minutes / 60)}/>h</label>
        <label><input aria-label="Minutes played" name="minutes" type="number" inputMode="numeric" min={0} max={59}
          defaultValue={draft.minutes % 60}/>m</label>
      </div>
      {game && session !== undefined && <>
        <div><label><input type="number" inputMode="numeric" aria-label="Minutes to add" min={1} required
          max={100_000_000 - game.minutes} value={session || ''} placeholder="0"
          onChange={event => setSession(Number(event.target.value))}/>min</label></div>
        <section className="session-length">
          {[15, 30, 60, 120].map(minutes => <button type="button" key={minutes} aria-pressed={session === minutes}
            onClick={() => setSession(minutes)}>{duration(minutes)}</button>)}
          <span aria-live="polite">Total {duration(game.minutes + session)}</span>
        </section>
      </>}
    </fieldset>
    <label className="field">Private notes
      <textarea name="notes" placeholder="Where did you leave off?" defaultValue={draft.notes} maxLength={10000} rows={2}/>
    </label>
  </>

  return <>
    <form className="stack game-editor" onSubmit={submit} aria-busy={busy} onChange={event => {
      const data = new FormData(event.currentTarget)
      if (mode === 'details' && original) setEdits(changedDetails(original, readDetails(data)))
      if (mode === 'review') setReviewDirty(data.get('review') !== (game?.review?.text ?? '') ||
        Number(data.get('rating')) !== (game?.review?.rating ?? 0) || data.has('public') !== !!game?.review?.isPublic)
    }} onKeyDown={event => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && mode !== 'deleteReview') {
        event.preventDefault()
        event.currentTarget.requestSubmit()
      }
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
            ) : estimate?.sourceId ? (
              <a className="editor-estimate" href={'https://howlongtobeat.com/game/' + estimate.sourceId} target="_blank"
                rel="noreferrer" title="View on HowLongToBeat">
                <Clock3 size={15}/>{duration(estimate.minutes)} main story <ExternalLink size={14}/>
              </a>
            ) : estimate && (
              <p className="editor-estimate"><Clock3 size={15}/>{duration(estimate.minutes)} main story</p>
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
        {!game && manual.length > 0 && <div className="field">Add to list
          <Dropdown label="Add to list" value={listId} onChange={setListId}
            options={[{value: '', label: 'No list'}, ...manual.map(({list}) => ({value: list.id, label: list.name}))]}/>
        </div>}
        {duplicate && <p className="muted" role="status">
          {duplicate.hidden ? 'This game is archived on ' : 'You already have this game on '}{duplicate.platform}.{' '}
          <button type="button" className="link" disabled={busy}
            onClick={() => leave(() => duplicate.hidden ? run(() => restore(duplicate)) : edit(duplicate))}>
            {duplicate.hidden ? 'Restore game' : 'Open game'}
          </button> or choose another platform.
        </p>}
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
            <button type="button" className="row" aria-label="Archive game" title="Archive game" disabled={busy}
              onClick={event => {
                const form = event.currentTarget.form
                if (!form?.reportValidity()) return
                if (changes?.title === '') return setError('Enter a game title.')
                void run(() => hide(game, changes))
              }}><Archive size={16}/><span>Archive</span></button>
          ) : (
            <button type="button" className="row" disabled={busy} onClick={() => leave(() => {
              setError('')
              setExpanded(false)
              setEdits(undefined)
              setDraft(undefined)
            })}><ArrowLeft size={16}/>Back</button>
          )}
          <div className="row push editor-toggles">
            {game && <button type="button" className="icon-btn" title="Manage lists" aria-label="Manage lists"
              disabled={busy} onClick={() => lists.open({type: 'assign', games: [game]})}><ListPlus size={19}/></button>}
            {!game && !copies.length && bookmark(draft.platform === 'PSN' ? draft : localGames.find(entry => sameGame(entry, draft)) ?? draft)}
            <button type="button" aria-label="Favorite" title="Favorite" className="icon-btn"
              aria-pressed={current.favorite} disabled={busy} onClick={() => quickEdit({favorite: !current.favorite})}>
              <FavoriteHeart active={current.favorite} size={19}/>
            </button>
          </div>
          <button disabled={busy || !!duplicate} type="submit" className="btn primary">
            {!game && <Plus size={16}/>}{!game ? 'Add game' : dirty ? 'Save changes' : 'Done'}
          </button>
        </div>
      ) : (
        <div className="row" key={mode}>
          {mode === 'review' && game?.review && <button type="button" className="btn square" aria-label="Delete review"
            title="Delete review" disabled={busy} onClick={() => show('deleteReview')}><Trash2 size={16}/></button>}
          <button type="button" className="btn" disabled={busy} autoFocus={mode === 'deleteReview'}
            onClick={() => mode === 'review' ? leave(() => show('details'), reviewDirty) : show('review')}>Cancel</button>
          {mode === 'review'
            ? <button type="submit" className="btn primary push" disabled={busy}>Save review</button>
            : <button type="submit" className="btn danger push" disabled={busy}>Delete review</button>}
        </div>
      )}
    </form>
    {discard && <Modal labelledBy="discard-title" close={() => setDiscard(undefined)}>
      <div className="stack">
        <h2 id="discard-title">Discard changes?</h2>
        <p className="muted">You have unsaved edits to this game.</p>
        <div className="pair">
          <button className="btn" autoFocus onClick={() => setDiscard(undefined)}>Keep editing</button>
          <button className="btn danger" onClick={() => { setDiscard(undefined); discard() }}>Discard</button>
        </div>
      </div>
    </Modal>}
  </>
}
