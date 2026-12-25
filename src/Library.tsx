import * as motion from 'motion/react-m'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow, Check, Clock3, CloudDownload, Columns3, EyeOff, Heart, NotebookPen, Star, Trophy,
  Plus, Search, SlidersHorizontal, SquareCheck, X,
} from 'lucide-react'
import { platforms, statuses, type Game, type GameTimes, type Status } from '../shared'
import { duration } from './games'
import type { LibraryQuery } from './navigation'
import { ActiveMark, Cover, FavoriteHeart, GameStatus, PlatformIcon, tiltCover } from './ui'
import { Board } from './Board'
import { Dropdown, PlatformSelect, StatusSelect } from './Dropdown'
import './library.css'

type Choice = Status | 'auto'
type Props = {
  query: LibraryQuery
  games: Game[]
  importGames: () => void
  times: Record<string, GameTimes>
  add: () => void
  edit: (game: Game) => void
  hide: (games: Game[]) => Promise<void>
  showHidden: () => void
  hiddenCount: number
  toggleFavorite: (game: Game) => void
  setStatuses: (ids: string[], choice: Choice) => Promise<void>
}

const sortOptions = [
  {value: '', label: 'Recently added'},
  {value: 'title', label: 'Title A to Z'},
  {value: 'playtime', label: 'Most played'},
  {value: 'shortest', label: 'Shortest first'},
  {value: 'last-played', label: 'Last played'},
]

export function Library({ query, games, times, add, edit, hide, hiddenCount, showHidden, toggleFavorite, setStatuses, importGames }: Props) {
  const {params, update} = query
  const scope = statuses.find(status => status.toLowerCase() === params.get('status')?.toLowerCase()) ?? 'All'
  const favorites = params.get('favorites') === '1'
  const platform = platforms.find(name => name.toLowerCase() === params.get('platform')?.toLowerCase()) ?? ''
  const genre = params.get('genre') ?? ''
  const order = sortOptions.find(option => option.value === params.get('sort')) ?? sortOptions[0]
  const search = params.get('q') ?? ''
  const board = params.get('view') === 'board'
  const [shown, setShown] = useState(120)
  const [filters, setFilters] = useState(!!platform || !!genre)
  const [selection, setSelection] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const searchField = useRef<HTMLInputElement>(null)
  const filterButton = useRef<HTMLButtonElement>(null)
  const words = search.toLowerCase().trim().split(/\s+/)
  const platformChoices = new Set(games.map(game => game.platform))
  if (platform) platformChoices.add(platform)
  const genres = [...new Set([genre, ...games.map(game => game.genre)].filter(Boolean))].sort()
  const matches = games.filter(game => (!favorites || game.favorite) &&
    (!platform || platform === game.platform) &&
    (!genre || genre === game.genre) &&
    words.every(word => game.title.toLowerCase().includes(word)))
  const visible = matches.filter(game => scope === 'All' || scope === game.status)
  const scopes = ['All', ...statuses].map(value => ({
    value, label: value === 'All' ? 'All games' : value,
    hint: String(value === 'All' ? matches.length : matches.filter(game => game.status === value).length),
  }))
  const storyTime = (game: Game) => game.status === 'Continuous' ? undefined : times[game.title]?.main
  if (order.value === 'title') visible.sort((a,b) => a.title.localeCompare(b.title))
  if (order.value === 'playtime') visible.sort((a,b) => b.minutes - a.minutes)
  if (order.value === 'shortest') visible.sort((a,b) => (storyTime(a) ?? Infinity) - (storyTime(b) ?? Infinity))
  if (order.value === 'last-played') visible.sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))

  useEffect(() => {
    if (!selection?.size) return
    const remaining = games.filter(game => selection.has(game.id))
    if (remaining.length !== selection.size) {
      setSelection(remaining.length ? new Set(remaining.map(game => game.id)) : null)
    }
  }, [games, selection])

  const cancelSelection = useCallback(() => {
    setSelection(null)
    filterButton.current?.focus({preventScroll: true})
  }, [])

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector('dialog[open], [role="combobox"][aria-expanded=true]')) return
      if (event.key === 'Escape') {
        if (selection) cancelSelection()
        else if (searchField.current === document.activeElement && searchField.current?.value) update({q: ''})
        else setFilters(false)
      }
      if ((event.key === 'k' && (event.metaKey || event.ctrlKey)) ||
          (event.key === '/' && !(event.target instanceof HTMLInputElement))) {
        event.preventDefault()
        searchField.current?.focus()
        searchField.current?.select()
      }
    }
    document.addEventListener('keydown', keydown)
    return () => document.removeEventListener('keydown', keydown)
  }, [selection, update, cancelSelection])

  async function apply(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
      if (selection) cancelSelection()
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function change(ids: string[], choice: Choice) {
    return apply(() => setStatuses(ids, choice))
  }

  function setScope(scope: string) {
    update({status: scope === 'All' ? '' : scope.toLowerCase()})
  }

  function choose(game: Game) {
    if (!selection) return edit(game)
    const next = new Set(selection)
    if (next.has(game.id)) next.delete(game.id)
    else next.add(game.id)
    setSelection(next)
  }

  function renderGame(game: Game, index: number) {
    const estimate = storyTime(game)
    const played = game.minutes > 0
    const left = estimate && played && !['Beaten', 'Dropped'].includes(game.status)
      ? estimate - game.minutes : 0
    const selected = selection?.has(game.id)
    return (
      <motion.article layout="position" layoutDependency={index} key={game.id} className="game" data-selected={selected}>
        <button className="game-open" aria-label={(selection ? 'Select ' : 'Edit ') + game.title}
          aria-pressed={selected} onClick={() => choose(game)}>
          <span className="poster" onPointerMove={board ? undefined : tiltCover}><Cover game={game}/></span>
          <span className="title-line">
            <span className="game-title" title={game.title}>{game.title}</span>
            <span className="platform">
              <PlatformIcon platform={game.platform}/>{!board && <>
                <span>{game.platform}</span>{game.genre && <span className="game-genre">{game.genre}</span>}
              </>}
            </span>
          </span>
          {selection && <span className="checkmark">{selected && <Check size={15}/>}</span>}
        </button>
        {!board && <div className="game-progress">
          <span className="time" title={played ? 'Time played' : estimate ? 'Main story on HowLongToBeat' : undefined}>
            <Clock3 size={14}/>{played ? duration(game.minutes) + ' played' : estimate ? duration(estimate) + ' story' : 'Unplayed'}
          </span>
          {left > 0 && !game.total && <span className="time-left">~{duration(left < 60 ? left : Math.round(left / 60) * 60)} left</span>}
          {!!game.total && <span className="trophies" title={game.platform === 'PSN' ? 'Trophies' : 'Achievements'}>
            <Trophy size={13}/>{game.earned ?? 0}/{game.total}
          </span>}
          {game.notes && <NotebookPen size={14} aria-label="Has notes"/>}
          {game.review && <span className="stars"><Star size={13}/>{game.review.rating}</span>}
          {!!game.total && <progress className="achievement-meter" aria-label={game.platform === 'PSN' ? 'Trophies' : 'Achievements'}
            value={game.earned ?? 0} max={game.total}/>}
        </div>}
        {board && <span className="time">{played ? duration(game.minutes) : 'Unplayed'}</span>}
        {selection ? <GameStatus status={game.status}/> :
          <StatusSelect className="quick-status" game={game} label={'Status of ' + game.title}
            value={game.statusMode === 'auto' ? 'auto' : game.status} disabled={busy}
            onChange={value => change([game.id], value as Choice)}>
            <GameStatus status={game.status}/>
          </StatusSelect>}
        {!selection && <button className="favorite" aria-label={'Favorite ' + game.title} aria-pressed={game.favorite}
          onClick={() => toggleFavorite(game)}>
          <FavoriteHeart active={game.favorite}/>
        </button>}
        {board && !selection && <button className="hide-game" aria-label={'Hide ' + game.title}
          title="Hide game" disabled={busy} onClick={() => apply(() => hide([game]))}><EyeOff size={16}/></button>}
      </motion.article>
    )
  }

  const items = visible.slice(0, shown)
  const activeFilters = Number(!!platform) + Number(!!genre)
  return (
    <section className="collection">
      <div className="library-controls">
        <div className="collection-top">
          <h2>Library <span>{games.length}</span></h2>
          <div className="search">
            <Search size={16}/>
            <input aria-label="Search games" placeholder="Find a game" value={search} ref={searchField}
              onChange={event => update({q: event.target.value})} />
            {search ? <button aria-label="Clear search" onClick={() => {update({q: ''}); searchField.current?.focus()}}>
              <X size={16}/></button> : <kbd>⌘ K</kbd>}
          </div>
          <Dropdown className="sort-games" label="Sort games" options={sortOptions} value={order.value} onChange={sort => update({sort})}>
            <ArrowDownWideNarrow size={16}/><span>{order.label}</span>
          </Dropdown>
          <button className="tool filters" ref={filterButton} aria-label="Filters" title="Filters" aria-expanded={filters}
            onClick={() => setFilters(!filters)}><SlidersHorizontal size={16}/><span>Filters</span>{activeFilters || null}</button>
          <button className="tool import" aria-label="Import" onClick={importGames}><CloudDownload size={17}/>Import</button>
          <button className="btn primary" aria-label="Add game" onClick={add}><Plus size={17}/>Add game</button>
        </div>
        <div className="filter-slot" inert={!filters} aria-hidden={!filters}>
          <div className="library-filters">
            <PlatformSelect label="Platform" value={platform} choices={[...platformChoices].sort()} onChange={platform => update({platform})}/>
            <Dropdown label="Genre" value={genre} onChange={genre => update({genre})}
              options={[{value: '', label: 'All genres'}, ...genres.map(value => ({value, label: value}))]}/>
            <button className="link" disabled={!activeFilters} onClick={() => update({platform: '', genre: ''})}>Reset</button>
            {hiddenCount > 0 && <button className="tool" onClick={showHidden}>
              <EyeOff size={16}/>Hidden games <span>{hiddenCount}</span>
            </button>}
            {!selection && <button className="tool" disabled={!visible.length || busy}
              onClick={() => {setFilters(false); setSelection(new Set())}}>
              <SquareCheck size={16}/>Select games
            </button>}
          </div>
        </div>
        <div className="library-tabs">
          <div className="scopes" role="group" aria-label="Filter by status">
            {scopes.map(({value, hint}) =>
              <button key={value} aria-pressed={scope === value} onClick={() => setScope(value)}>
                {scope === value && <ActiveMark group="library-status"/>}
                {value}{value !== 'All' && hint !== '0' && <small>{hint}</small>}
              </button>
            )}
          </div>
          <Dropdown label="Filter by status" className="mobile-status" value={scope} options={scopes} onChange={setScope}/>
          <button className="tool" aria-label="Favorites" title="Favorites" aria-pressed={favorites}
            onClick={() => update({favorites: favorites ? '' : '1'})}><Heart size={17} fill={favorites ? 'currentColor' : 'none'}/><span>Favorites</span></button>
          <button className="tool" aria-label="Board" title="Group by status and drag games" aria-pressed={board}
            onClick={() => update({view: board ? '' : 'board'})}><Columns3 size={16}/><span>Board</span></button>
        </div>
        {selection && <div className="bulk" role="group" aria-label="Bulk actions">
          <strong aria-live="polite">{selection.size} selected</strong>
          <button autoFocus onClick={() => setSelection(new Set(visible.map(game => game.id)))}>Select all {visible.length}</button>
          <StatusSelect label="Set status for selected games" disabled={!selection.size || busy} value=""
            onChange={value => change([...selection], value as Choice)}>Set status</StatusSelect>
          <button className="btn" aria-label="Hide selected games" disabled={!selection.size || busy}
            onClick={() => apply(() => hide(games.filter(game => selection.has(game.id))))}>
            <EyeOff size={15}/>Hide
          </button>
          <button className="icon-btn" aria-label="Cancel selection" title="Cancel selection"
            onClick={cancelSelection}><X size={16}/></button>
        </div>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!visible.length && (
        <div className="empty stack">
          {games.length ? <><h3>No matching games</h3><button className="link" onClick={() => {
            update({q: '', platform: '', genre: '', status: '', favorites: ''})
          }}>Clear filters</button></> :
            hiddenCount ? <><h3>All your games are hidden</h3>
              <button className="link" onClick={showHidden}>View hidden games</button></> :
            <><h3>Your library is empty</h3><p>Import your games from Steam or PlayStation, or add one to start.</p>
              <button className="btn primary" onClick={add}><Plus size={16}/>Add your first game</button></>}
        </div>
      )}
      {items.length > 0 && (board ?
        <Board games={visible} scope={scope} renderGame={renderGame} selecting={!!selection} change={change}/> :
        <div className="shelf">{items.map(renderGame)}</div>)}
      {!board && visible.length > shown &&
        <button className="btn more" onClick={() => setShown(shown + 120)}>Show more games</button>}
    </section>
  )
}

export function Stats({ games }: {games: Game[]}) {
  const played = games.reduce((sum, game) => sum + game.minutes, 0)
  const finite = games.filter(game => game.status !== 'Continuous').length
  const beaten = games.filter(game => game.status === 'Beaten').length
  const top = games.filter(game => game.minutes).sort((a,b) => b.minutes - a.minutes).slice(0, 8)
  return (
    <section className="stats stack">
      <div className="summary">
        <p><strong>{games.length}</strong>Games</p>
        <p><strong>{duration(played)}</strong>Time played</p>
        <p><strong>{Math.round(beaten * 100 / (finite || 1))}%</strong>Beaten</p>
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
