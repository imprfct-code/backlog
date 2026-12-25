import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow, Check, ChevronDown, Clock3, Heart, LayoutGrid, List,
  Plus, Search, SlidersHorizontal, SquareCheck, X,
} from 'lucide-react'
import { statuses, type Game, type Status } from '../shared'
import { duration } from './games'
import { Cover, GameStatus, PlatformIcon, StatusOptions } from './ui'

type Choice = Status | 'auto'
type Props = {
  games: Game[]
  page: string
  add: () => void
  edit: (game: Game) => void
  toggleFavorite: (game: Game) => void
  setStatuses: (ids: string[], choice: Choice) => Promise<void>
  goToLibrary: () => void
}

const orders = ['Recently added', 'Title A–Z', 'Most played', 'Shortest first', 'Last played']
const date = new Intl.DateTimeFormat('en', {month: 'short', day: 'numeric', year: 'numeric'})

export function Library({ games, page, add, edit, toggleFavorite, setStatuses, goToLibrary }: Props) {
  const [shown, setShown] = useState(120)
  const [platform, setPlatform] = useState('')
  const [genre, setGenre] = useState('')
  const [order, setOrder] = useState(orders[0])
  const [search, setSearch] = useState('')
  const [list, setList] = useState(localStorage.getItem('backlog.view') === 'list')
  const [menu, setMenu] = useState<'sort' | 'filter' | null>(null)
  const [selection, setSelection] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const searchField = useRef<HTMLInputElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const query = search.trim().toLowerCase()
  const visible = games.filter(game =>
    (!platform || platform === game.platform) &&
    (!genre || genre === game.genre) &&
    game.title.toLowerCase().includes(query))
  if (order === 'Title A–Z') visible.sort((a,b) => a.title.localeCompare(b.title))
  if (order === 'Most played') visible.sort((a,b) => b.minutes - a.minutes)
  if (order === 'Shortest first') visible.sort((a,b) => (a.hours ?? Infinity) - (b.hours ?? Infinity))
  if (order === 'Last played') visible.sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))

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

  function setView(next: boolean) {
    localStorage.setItem('backlog.view', next ? 'list' : 'grid')
    setList(next)
    setMenu(null)
  }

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

  const activeFilters = Number(!!platform) + Number(!!genre)
  return (
    <section className="collection">
      <div className="toolbar">
        <div className="search">
          <Search size={15}/>
          <input aria-label="Search games" placeholder="Search games" value={search} ref={searchField}
            onChange={event => setSearch(event.target.value)} />
          {search ? <button aria-label="Clear search" onClick={() => setSearch('')}><X size={14}/></button> : <kbd>⌘ K</kbd>}
        </div>
        <div className="tools" ref={toolbar}>
          <button className="tool" aria-label="Select games" aria-pressed={!!selection}
            onClick={() => { setSelection(selection ? null : new Set()); setMenu(null) }}>
            <SquareCheck size={15}/><span>Select</span>
          </button>
          <button className="tool" aria-label="Filters" aria-expanded={menu === 'filter'} data-on={!!activeFilters}
            onClick={() => setMenu(menu === 'filter' ? null : 'filter')}>
            <SlidersHorizontal size={15}/><span>Filter</span>{activeFilters || null}
          </button>
          <button className="tool" aria-label="Sort games" title={order} aria-expanded={menu === 'sort'}
            data-on={order !== orders[0]} onClick={() => setMenu(menu === 'sort' ? null : 'sort')}>
            <ArrowDownWideNarrow size={16}/><span>{order}</span><ChevronDown className="caret" size={13}/>
          </button>
          <div className="view-mode">
            <button aria-label="Grid view" aria-pressed={!list} onClick={() => setView(false)}><LayoutGrid size={15}/></button>
            <button aria-label="List view" aria-pressed={list} onClick={() => setView(true)}><List size={16}/></button>
          </div>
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
        <button className="icon-btn" aria-label="Cancel selection" onClick={() => setSelection(null)}><X size={16}/></button>
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
      {!visible.length && (
        <div className="empty stack">
          {games.length ? <><h3>No matching games</h3><button className="link" onClick={() => {
            setSearch(''); setPlatform(''); setGenre('')
          }}>Clear filters</button></> : page !== 'Library' ?
            <><h3>{page === 'Favorites' ? 'No favorites yet' : 'No games with this status'}</h3>
              <button className="link" onClick={goToLibrary}>Browse library</button></> :
            <><h3>Your library is empty</h3><p>Import your games from Steam or PlayStation, or add one to start.</p>
              <button className="btn primary" onClick={add}><Plus size={16}/>Add your first game</button></>}
        </div>
      )}
      <div className={list ? 'games as-list' : 'games'}>
        {list && visible.length > 0 && <div className="list-head">
          <span>Game</span><span>Status</span><span>Playtime</span><span className="last-played">Last played</span><span className="achievements">Achievements</span>
        </div>}
        {visible.slice(0, shown).map(game => (
          <article key={game.id} className="game" data-selected={selection?.has(game.id)}>
            <button className="game-open" aria-label={(selection ? 'Select ' : 'Edit ') + game.title}
              aria-pressed={selection?.has(game.id)} onClick={() => choose(game)}>
              <span className="poster"><Cover game={game}/></span>
              <span className="title-line"><span className="game-title" title={game.title}>{game.title}</span>
                <span className="platform" title={game.platform}><PlatformIcon platform={game.platform}/></span>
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
            {list && <>
              <span className="last-played">{game.lastPlayed ? date.format(game.lastPlayed) : '—'}</span>
              <span className="achievements">{game.total ? (game.earned ?? 0) + ' / ' + game.total : '—'}</span>
            </>}
            {!selection && <button className="favorite" aria-label={'Favorite ' + game.title} aria-pressed={game.favorite}
              onClick={() => toggleFavorite(game)}>
              <Heart size={15} fill={game.favorite ? 'currentColor' : 'none'} />
            </button>}
          </article>
        ))}
      </div>
      {visible.length > shown &&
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
