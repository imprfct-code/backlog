import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow, Check, ChevronDown, BookOpen, Clock3, CloudDownload, Columns3, Heart, Images, PanelRight, Table2,
  Plus, Search, SlidersHorizontal, SquareCheck, Trash2, X,
} from 'lucide-react'
import { statuses, type Game, type GameTimes, type Status } from '../shared'
import { duration } from './games'
import { Cover, GameStatus, PlatformIcon, StatusOptions } from './ui'
import { Board } from './Board'
import { FocusView } from './FocusView'
import { WideArt } from './NowPlaying'
import './library.css'

type Choice = Status | 'auto'
type Props = {
  games: Game[]
  importGames: () => void
  times: Record<string, GameTimes>
  add: () => void
  edit: (game: Game) => void
  remove: (games: Game[]) => void
  toggleFavorite: (game: Game) => void
  setStatuses: (ids: string[], choice: Choice) => Promise<void>
}

const views = { Journal: BookOpen, Gallery: Images, Board: Columns3, Table: Table2, Focus: PanelRight }
type View = keyof typeof views
const orders = ['Recently added', 'Title A–Z', 'Most played', 'Shortest first', 'Last played']
const date = new Intl.DateTimeFormat('en', {month: 'short', day: 'numeric', year: 'numeric'})

export function Library({ games, times, add, edit, remove, toggleFavorite, setStatuses, importGames }: Props) {
  const [scope, setScope] = useState('All')
  const [shown, setShown] = useState(120)
  const [platform, setPlatform] = useState('')
  const [genre, setGenre] = useState('')
  const [order, setOrder] = useState(orders[0])
  const [search, setSearch] = useState('')
  const [view, setView] = useState<View>(() => {
    const saved = localStorage.getItem('backlog.layout')
    return saved && Object.hasOwn(views, saved) ? saved as View : 'Journal'
  })
  const [menu, setMenu] = useState<'sort' | 'filter' | null>(null)
  const [selection, setSelection] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const searchField = useRef<HTMLInputElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const query = search.trim().toLowerCase()
  const inScope = (game: Game, name: string) => name === 'All' || (name === 'Favorites' ? game.favorite : game.status === name)
  const visible = games.filter(game => inScope(game, scope) &&
    (!platform || platform === game.platform) &&
    (!genre || genre === game.genre) &&
    game.title.toLowerCase().includes(query))
  if (order === 'Title A–Z') visible.sort((a,b) => a.title.localeCompare(b.title))
  if (order === 'Most played') visible.sort((a,b) => b.minutes - a.minutes)
  if (order === 'Shortest first') visible.sort((a,b) => (times[a.title]?.main ?? Infinity) - (times[b.title]?.main ?? Infinity))
  if (order === 'Last played') visible.sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))

  useEffect(() => {
    if (!selection?.size) return
    const remaining = games.filter(game => selection.has(game.id))
    if (remaining.length !== selection.size) {
      setSelection(remaining.length ? new Set(remaining.map(game => game.id)) : null)
    }
  }, [games, selection])

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return
      if (event.key === 'Escape') {
        setMenu(null)
        setSelection(null)
      }
      if ((event.key === 'k' && (event.metaKey || event.ctrlKey)) ||
          (event.key === '/' && event.target !== searchField.current)) {
        event.preventDefault()
        searchField.current?.focus()
      }
    }
    function dismiss(event: PointerEvent) {
      if (!toolbar.current?.contains(event.target as Node)) setMenu(null)
    }
    document.addEventListener('keydown', keydown)
    document.addEventListener('pointerdown', dismiss)
    return () => {
      document.removeEventListener('keydown', keydown)
      document.removeEventListener('pointerdown', dismiss)
    }
  }, [])

  async function change(ids: string[], choice: Choice) {
    setBusy(true)
    setError('')
    try {
      await setStatuses(ids, choice)
      setSelection(null)
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function choose(game: Game) {
    if (!selection) return edit(game)
    const next = new Set(selection)
    if (next.has(game.id)) next.delete(game.id)
    else next.add(game.id)
    setSelection(next)
  }

  function renderGame(game: Game) {
    const estimate = times[game.title]?.main
    return (
      <article key={game.id} className="game" data-selected={selection?.has(game.id)}>
        <button className="game-open" aria-label={(selection ? 'Select ' : 'Edit ') + game.title}
          aria-pressed={selection?.has(game.id)} onClick={() => choose(game)}>
          <span className="poster">{view === 'Gallery' ? <WideArt game={game}/> : <Cover game={game}/>}</span>
          <span className="title-line"><span className="game-title" title={game.title}>{game.title}</span>
            <span className="platform" title={game.platform}><PlatformIcon platform={game.platform}/></span>
            {view === 'Journal' && <span className="game-extra">
              <span>{game.platform}{game.genre && ' · ' + game.genre}</span>
              {game.review && <span className="game-rating">{'★'.repeat(game.review.rating)}</span>}
            </span>}
          </span>
          {selection && <span className="checkmark">{selection.has(game.id) && <Check size={13}/>}</span>}
        </button>
        <label className="quick-status" title={game.statusMode === 'auto' ? 'Automatic status' : 'Manual status'}>
          <GameStatus status={game.status}/><ChevronDown size={12}/>
          <select value={game.statusMode === 'auto' ? 'auto' : game.status} aria-label={'Status of ' + game.title}
            disabled={busy || !!selection} onChange={event => change([game.id], event.target.value as Choice)}>
            <StatusOptions game={game}/>
          </select>
        </label>
        <span className="time" title={duration(game.minutes)}>
          {game.minutes > 0 ? <><Clock3 size={12}/>{game.minutes < 60 ? duration(game.minutes) : Math.floor(game.minutes / 60) + 'h'}</> : '—'}
        </span>
        {view === 'Journal' && <div className="log-detail">
          <span>{game.notes || game.review?.text || (game.lastPlayed ? 'Last played ' + date.format(game.lastPlayed) : estimate ? duration(estimate) + ' main story' : 'No play history')}</span>
          {game.total ? <span className="log-progress">
            <progress value={game.earned ?? 0} max={game.total} aria-label="Achievements"/>
            {game.earned ?? 0} / {game.total}
          </span> : estimate && (game.lastPlayed || game.notes || game.review) && <span>{duration(estimate)} main story</span>}
        </div>}
        {view === 'Table' && <>
          <span className="last-played">{game.lastPlayed ? date.format(game.lastPlayed) : '—'}</span>
          <span className="achievements">{game.total ? (game.earned ?? 0) + ' / ' + game.total : '—'}</span>
        </>}
        {!selection && <>
          <button className="favorite" aria-label={'Favorite ' + game.title} aria-pressed={game.favorite}
            onClick={() => toggleFavorite(game)}>
            <Heart size={15} fill={game.favorite ? 'currentColor' : 'none'} />
          </button>
          <button className="remove-game" aria-label={'Remove ' + game.title + ' from library'}
            title="Remove from library" disabled={busy} onClick={() => remove([game])}>
            <Trash2 size={15}/>
          </button>
        </>}
      </article>
    )
  }

  const items = visible.slice(0, shown)
  const activeFilters = Number(!!platform) + Number(!!genre)
  return (
    <section className="collection">
      <div className="collection-top">
        <h2>Library <span>{games.length}</span></h2>
        <div className="page-actions">
          <button className="tool" aria-label="Import" onClick={importGames}><CloudDownload size={16}/>Import</button>
          <button className="btn primary" aria-label="Add game" onClick={add}><Plus size={16}/>Add game</button>
        </div>
        <div className="view-mode" role="group" aria-label="Library view">
          {Object.entries(views).map(([name, Icon]) =>
            <button key={name} aria-pressed={view === name} onClick={() => {
              setView(name as View)
              localStorage.setItem('backlog.layout', name)
            }}><Icon size={15}/>{name}</button>
          )}
        </div>
      </div>
      <div className="toolbar">
        <div className="scopes" aria-label="Filter by status">
          {['All', ...statuses, 'Favorites'].map(name =>
            <button key={name} aria-pressed={scope === name}
              onClick={() => {setScope(name); setShown(120); setMenu(null)}}>
              {name}{name !== 'All' && <small>{games.filter(game => inScope(game, name)).length}</small>}
            </button>
          )}
        </div>
        <div className="search">
          <Search size={15}/>
          <input aria-label="Search games" placeholder="Search games" value={search} ref={searchField}
            onChange={event => setSearch(event.target.value)} />
          {search ? <button aria-label="Clear search" onClick={() => setSearch('')}><X size={14}/></button> : <kbd>⌘ K</kbd>}
        </div>
        <div className="tools" ref={toolbar}>
          <button className="tool" aria-label="Select games" title="Select games" aria-pressed={!!selection}
            onClick={() => { setSelection(selection ? null : new Set()); setMenu(null) }}>
            <SquareCheck size={16}/>
          </button>
          <button className="tool" aria-label="Filters" title="Filters" aria-expanded={menu === 'filter'} data-on={!!activeFilters}
            onClick={() => setMenu(menu === 'filter' ? null : 'filter')}>
            <SlidersHorizontal size={16}/>{activeFilters || null}
          </button>
          <button className="tool" aria-label="Sort games" title={order} aria-expanded={menu === 'sort'}
            data-on={order !== orders[0]} onClick={() => setMenu(menu === 'sort' ? null : 'sort')}>
            <ArrowDownWideNarrow size={16}/>
          </button>
          {menu === 'filter' && (
            <div className="pop stack">
              <label className="field">Platform
                <select value={platform} onChange={event => setPlatform(event.target.value)}>
                  <option value="">All platforms</option>
                  {[...new Set(games.map(game => game.platform))].sort().map(p => <option key={p}>{p}</option>)}
                </select>
              </label>
              <label className="field">Genre
                <select value={genre} onChange={event => setGenre(event.target.value)}>
                  <option value="">All genres</option>
                  {[...new Set(games.map(game => game.genre).filter(Boolean))].sort().map(g => <option key={g}>{g}</option>)}
                </select>
              </label>
              <div className="row">
                <button className="link" onClick={() => {setPlatform(''); setGenre('')}}>Reset</button>
                <button className="btn" onClick={() => setMenu(null)}>Done</button>
              </div>
            </div>
          )}
          {menu === 'sort' && (
            <div className="pop sort">
              {orders.map(item => <button key={item} onClick={() => {setOrder(item); setMenu(null)}}>
                {item} {order === item && <Check size={15}/>}
              </button>)}
            </div>
          )}
        </div>
      </div>
      {selection && <div className="bulk">
        <strong>{selection.size} selected</strong>
        <button onClick={() => setSelection(new Set(visible.map(game => game.id)))}>Select all {visible.length}</button>
        <select disabled={!selection.size || busy} aria-label="Set status for selected games" value=""
          onChange={event => change([...selection], event.target.value as Choice)}>
          <option value="" disabled>Set status</option><StatusOptions/>
        </select>
        <button className="btn danger" aria-label="Remove selected games" disabled={!selection.size || busy}
          onClick={() => remove(games.filter(game => selection.has(game.id)))}>
          <Trash2 size={14}/>Remove
        </button>
        <button className="icon-btn" aria-label="Cancel selection" onClick={() => setSelection(null)}><X size={16}/></button>
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
      {!visible.length && (
        <div className="empty stack">
          {games.length ? <><h3>No matching games</h3><button className="link" onClick={() => {
            setSearch(''); setPlatform(''); setGenre(''); setScope('All')
          }}>Clear filters</button></> :
            <><h3>Your library is empty</h3><p>Import your games from Steam or PlayStation, or add one to start.</p>
              <button className="btn primary" onClick={add}><Plus size={16}/>Add your first game</button></>}
        </div>
      )}
      {items.length > 0 && (view === 'Board' ?
        <Board games={visible} renderGame={renderGame} selecting={!!selection} change={change}/> :
        view === 'Focus' ? <FocusView games={items} times={times} renderGame={renderGame} selecting={!!selection} edit={edit}/> :
        <div className={'games ' + (view === 'Table' ? 'as-list' : view.toLowerCase())}>
          {view === 'Table' && <div className="list-head">
            <span>Game</span><span>Status</span><span>Playtime</span><span className="last-played">Last played</span><span className="achievements">Achievements</span>
          </div>}
          {items.map(renderGame)}
        </div>)}
      {view !== 'Board' && visible.length > shown &&
        <button className="btn more" onClick={() => setShown(shown + 120)}>Show more games</button>}
    </section>
  )
}

export function Stats({ games }: {games: Game[]}) {
  const played = games.reduce((sum, game) => sum + game.minutes, 0)
  const completed = games.filter(game => game.status === 'Completed' || game.status === '100%').length
  const top = games.filter(game => game.minutes).sort((a,b) => b.minutes - a.minutes).slice(0, 8)
  return (
    <section className="stats stack">
      <div className="summary">
        <p><strong>{games.length}</strong>Games</p>
        <p><strong>{duration(played)}</strong>Time played</p>
        <p><strong>{Math.round(completed * 100 / (games.length || 1))}%</strong>Completed</p>
        <p><strong>{games.reduce((sum,g) => sum + (g.earned ?? 0), 0)}</strong>Achievements & trophies</p>
      </div>
      <div className="charts">
        <div className="stack">
          <h3>By status</h3>
          {statuses.map(status => {
            const count = games.filter(g => g.status === status).length
            return <div key={status} className="chart-item">
              <GameStatus status={status}/><meter value={count} max={games.length || 1} />{count}
            </div>
          })}
        </div>
        <div className="stack">
          <h3>Most played</h3>
          {!top.length && <p className="muted">Log playtime or import a profile to see your most played games.</p>}
          {top.map(game => <div key={game.id} className="row">
            <span className="mini"><Cover game={game}/></span>
            <span className="game-title">{game.title}</span>
            <span className="time">{duration(game.minutes)}</span>
          </div>)}
        </div>
      </div>
    </section>
  )
}
