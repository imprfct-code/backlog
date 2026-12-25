import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow, Check, ChevronDown, Clock3, Heart, LayoutGrid, List, Plus,
  Search, SlidersHorizontal, X,
} from 'lucide-react'
import { statuses, type Game } from '../shared'
import { duration } from './games'
import { Cover, GameStatus, PlatformIcon } from './ui'

type Props = {
  games: Game[]
  favorites: boolean
  add: () => void
  edit: (game: Game) => void
  toggleFavorite: (game: Game) => void
}

const orders = ['Recently added', 'Title A–Z', 'Most played', 'Shortest first', 'Last played']

export function Library({ games, favorites, add, edit, toggleFavorite }: Props) {
  const [shown, setShown] = useState(60)
  const [status, setStatus] = useState('All games')
  const [platform, setPlatform] = useState('')
  const [genre, setGenre] = useState('')
  const [order, setOrder] = useState(orders[0])
  const [search, setSearch] = useState('')
  const [list, setList] = useState(localStorage.getItem('backlog.view') === 'list')
  const [menu, setMenu] = useState<'sort' | 'filter' | null>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const library = games.filter(game => !favorites || game.favorite)
  const query = search.trim().toLowerCase()
  const visible = library.filter(game =>
    (status === 'All games' || game.status === status) &&
    (!platform || platform === game.platform) &&
    (!genre || genre === game.genre) &&
    game.title.toLowerCase().includes(query))
  if (order === 'Title A–Z') visible.sort((a,b) => a.title.localeCompare(b.title))
  if (order === 'Most played') visible.sort((a,b) => b.minutes - a.minutes)
  if (order === 'Shortest first') visible.sort((a,b) => (a.hours ?? Infinity) - (b.hours ?? Infinity))
  if (order === 'Last played') visible.sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenu(null)
      if (document.querySelector('dialog[open]')) return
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
  function clear() {
    setStatus('All games')
    setSearch('')
    setPlatform('')
    setGenre('')
    setMenu(null)
  }
  const activeFilters = Number(!!platform) + Number(!!genre)

  return (
    <section className="collection">
      <div className="library-title">
        <h2>{favorites ? 'Favorites' : 'My library'} <span className="count">{library.length}</span></h2>
        <div className="search">
          <Search size={16}/>
          <input aria-label="Search games" placeholder="Search games..." value={search} ref={searchField}
            onChange={event => setSearch(event.target.value)} />
          {search ? <button aria-label="Clear search" onClick={() => setSearch('')}><X size={14}/></button> : <kbd>/</kbd>}
        </div>
        <button className="btn add" onClick={add}><Plus size={17} /> Add game</button>
      </div>
      <div className="library-options">
        <div className="categories" aria-label="Game status">
          {['All games', 'Playing', 'Backlog', 'Completed', 'Paused', 'Dropped'].map(item =>
            <button key={item} aria-pressed={item === status} onClick={() => setStatus(item)}>
              {item}
            </button>
          )}
        </div>
        <div className="tools" ref={toolbar}>
          <button className="tool" aria-label="Filters" aria-expanded={menu === 'filter'} data-on={!!activeFilters}
            onClick={() => setMenu(menu === 'filter' ? null : 'filter')}>
            <SlidersHorizontal size={15}/><span>Filters</span>{activeFilters || <ChevronDown size={13}/>}
          </button>
          <button className="tool" aria-label="Sort games" title={order} aria-expanded={menu === 'sort'}
            data-on={order !== orders[0]} onClick={() => setMenu(menu === 'sort' ? null : 'sort')}>
            <ArrowDownWideNarrow size={17}/><span>Sort</span><ChevronDown size={13}/>
          </button>
          <div className="view-mode">
            <button aria-label="Grid view" aria-pressed={!list} onClick={() => setView(false)}><LayoutGrid size={16}/></button>
            <button aria-label="List view" aria-pressed={list} onClick={() => setView(true)}><List size={17}/></button>
          </div>
          {menu === 'filter' && (
            <div className="pop stack">
              <label className="field">Platform
                <select value={platform} onChange={event => setPlatform(event.target.value)}>
                  <option value="">All platforms</option>
                  {[...new Set(library.map(game => game.platform))].sort().map(p => <option key={p}>{p}</option>)}
                </select>
              </label>
              <label className="field">Genre
                <select value={genre} onChange={event => setGenre(event.target.value)}>
                  <option value="">All genres</option>
                  {[...new Set(library.map(game => game.genre).filter(Boolean))].sort().map(g => <option key={g}>{g}</option>)}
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
      {!visible.length && (
        <div className="empty stack">
          {library.length > 0 ? <><h3>No matching games</h3><button className="link" onClick={clear}>Clear filters</button></>
            : favorites ? <><Heart /><h3>No favorites yet</h3><p>Use the heart on a game in your library to save it here.</p></>
            : <><h3>Your library is empty</h3><p>Import your games from Steam or PlayStation, or add one to start.</p>
              <button className="btn primary" onClick={add}><Plus size={16}/>Add your first game</button></>}
        </div>
      )}
      <div className={list ? 'games as-list' : 'games'}>
        {visible.slice(0, shown).map(game => (
          <article key={game.id} className="game">
            <button className="game-open" aria-label={'Edit ' + game.title} onClick={() => edit(game)}>
              <span className="poster">
                <Cover game={game}/>
                <span className="platform" title={game.platform}><PlatformIcon platform={game.platform}/></span>
              </span>
              <span className="game-title" title={game.title}>{game.title}</span>
              <span className="game-info">
                <GameStatus status={game.status}/>
                {game.minutes > 0 && <span className="time"><Clock3 size={12}/> {duration(game.minutes)}</span>}
              </span>
            </button>
            <button className="favorite" aria-label={'Favorite ' + game.title} aria-pressed={game.favorite}
              onClick={() => toggleFavorite(game)}>
              <Heart size={16} fill={game.favorite ? 'currentColor' : 'none'} />
            </button>
          </article>
        ))}
      </div>
      {visible.length > shown &&
        <button className="btn more" onClick={() => setShown(shown + 60)}>Show more games</button>}
    </section>
  )
}

export function Stats({ games }: {games: Game[]}) {
  const played = games.reduce((sum, game) => sum + game.minutes, 0)
  const completed = games.filter(game => game.status === 'Completed').length
  const top = games.filter(game => game.minutes).sort((a,b) => b.minutes - a.minutes).slice(0, 8)
  return (
    <section className="stats stack">
      <h2>Library stats</h2>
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
