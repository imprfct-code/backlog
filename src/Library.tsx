import { Skeleton } from './Skeleton'
import { Menu } from '@base-ui/react/menu'
import * as motion from 'motion/react-m'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  Archive, ArrowLeft, BrushCleaning, Check, CloudDownload, Columns3, Ellipsis, Heart, Layers, LayoutGrid, List, ListPlus,
  NotebookPen, Plus, RefreshCw, Search, SlidersHorizontal, SquareCheck, Star, Trophy, X,
} from 'lucide-react'
import { platforms, statuses, type Game, type GameTimes, type Status } from '../shared'
import { duration, gameEstimate, matchesTitle, timeLeft } from './games'
import type { LibraryQuery } from './navigation'
import { ActiveMark, Cover, FavoriteHeart, GameStatus, Modal, PlatformIcon, tiltCover } from './ui'
import { Shelves } from './Shelves'
import { Board } from './Board'
import { ListBar } from './ListBar'
import { listDataNotice, matchesTag, tagOptions } from './listGames'
import type { Lists } from './useLists'
import type { useProgress } from './useProgress'
import { Dropdown, PlatformSelect, StatusSelect } from './Dropdown'
import './library.css'

type Choice = Status | 'auto'
type Props = {
  query: LibraryQuery
  lists: Lists
  games: Game[]
  featured?: Game
  importGames: () => void
  progress: ReturnType<typeof useProgress>['control']
  times: Record<string, GameTimes>
  add: () => void
  edit: (game: Game) => void
  hide: (games: Game[]) => Promise<void>
  showHidden: () => void
  cleanUp?: () => void
  hiddenCount: number
  toggleFavorite: (game: Game) => void
  setStatuses: (ids: string[], choice: Choice) => Promise<void>
}

const sortOptions = [
  {value: '', label: 'Recently added'},
  {value: 'title', label: 'Title A to Z'},
  {value: 'playtime', label: 'Most played'},
  {value: 'shortest', label: 'Shortest story'},
  {value: 'remaining', label: 'Least time left'},
  {value: 'last-played', label: 'Last played'},
]
const listSortOptions = [{value: '', label: 'List order'}, {value: 'recent', label: 'Recently added'}, ...sortOptions.slice(1)]

function compactTime(minutes: number) {
  if (minutes < 60) return duration(minutes)
  const precision = minutes < 600 && minutes % 60 ? 1 : 0
  return (minutes / 60).toFixed(precision) + 'h'
}

const timeOptions = [
  {value: '', label: 'Any duration'},
  ...[2, 5, 10, 20, 40].map(hours => ({value: String(hours), label: 'Up to ' + hours + 'h left'})),
]

export default function Library({ query, games, featured, lists, times, add, edit, hide, hiddenCount, showHidden, cleanUp, toggleFavorite, setStatuses, importGames, progress }: Props) {
  const {params, update, browse} = query
  const home = query.shelves && !!games.length
  const active = lists.active
  const source = active?.games ?? games
  const scope = statuses.find(status => status.toLowerCase() === params.get('status')?.toLowerCase()) ?? 'All'
  const favorites = params.get('favorites') === '1'
  const platform = platforms.find(name => name.toLowerCase() === params.get('platform')?.toLowerCase()) ?? ''
  const genre = params.get('genre') ?? ''
  const left = timeOptions.find(option => option.value === params.get('left'))?.value ?? ''
  const orders = active && !active.list.rules ? listSortOptions : sortOptions
  const order = orders.find(option => option.value === params.get('sort')) ?? orders[0]
  const search = params.get('q') ?? ''
  const board = params.get('view') === 'board'
  const covers = params.get('view') === 'covers'
  const [shown, setShown] = useState(120)
  const [filters, setFilters] = useState(false)
  const [selection, setSelection] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const searchField = useRef<HTMLInputElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const tabs = useRef<HTMLDivElement>(null)

  const findGame = useCallback(() => {
    if (home) flushSync(browse)
    searchField.current?.focus()
    searchField.current?.select()
  }, [home, browse])

  useEffect(() => {
    const bar = tabs.current
    const current = bar?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (bar && current && bar.scrollWidth > bar.clientWidth) {
      bar.scrollLeft = current.offsetLeft - (bar.clientWidth - current.offsetWidth) / 2
    }
  }, [scope, home])
  const remaining = (game: Game) => timeLeft(game, times[game.title]) ?? Infinity
  const platformChoices = new Set(source.map(game => game.platform))
  if (platform) platformChoices.add(platform)
  const {tags} = lists.library
  const genres = useMemo(() => {
    const options = tagOptions({games: source, tags})
    if (genre && !options.includes(genre)) options.push(genre)
    return [{value: '', label: 'All genres & tags'}, ...options.map(value => ({value, label: value}))]
  }, [source, tags, genre])
  const matchTag = genre && matchesTag(genre, tags)
  const matches = source.filter(game => (!favorites || game.favorite) &&
    (!platform || platform === game.platform) &&
    (!matchTag || matchTag(game)) &&
    (!left || remaining(game) <= Number(left) * 60) &&
    matchesTitle(game.title, search))
  const visible = matches.filter(game => scope === 'All' || scope === game.status)
  const scopes = ['All', ...statuses].map(value => ({
    value, count: value === 'All' ? matches.length : matches.filter(game => game.status === value).length,
  }))
  const storyTime = (game: Game) => game.status === 'Continuous' ? undefined : gameEstimate(game, times[game.title])?.minutes
  if (order.value === 'recent') visible.sort((a,b) => b.createdAt - a.createdAt)
  if (order.value === 'title') visible.sort((a,b) => a.title.localeCompare(b.title))
  if (order.value === 'playtime') visible.sort((a,b) => b.minutes - a.minutes)
  if (order.value === 'shortest') visible.sort((a,b) => (storyTime(a) ?? Infinity) - (storyTime(b) ?? Infinity))
  if (order.value === 'remaining') visible.sort((a,b) => remaining(a) - remaining(b))
  if (order.value === 'last-played') visible.sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))

  const selectedGames = selection ? visible.filter(game => selection.has(game.id)) : []
  const allSelected = selectedGames.length > 0 && selectedGames.length === visible.length
  useEffect(() => {
    if (selection && selectedGames.length !== selection.size) {
      setSelection(new Set(selectedGames.map(game => game.id)))
    }
  }, [selection, selectedGames])

  const cancelSelection = useCallback(() => {
    setSelection(null)
    menuButton.current?.focus({preventScroll: true})
  }, [])

  useEffect(() => {
    setSelection(null)
    setShown(120)
  }, [active?.list.id, home])

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open], [role="menu"], [role="combobox"][aria-expanded=true]')) return
      if (event.key === 'Escape') {
        if (selection) cancelSelection()
        else if (searchField.current === document.activeElement && searchField.current?.value) update({q: ''})
      }
      if ((event.key === 'k' && (event.metaKey || event.ctrlKey)) ||
          (event.key === '/' && !(event.target instanceof HTMLInputElement))) {
        event.preventDefault()
        findGame()
      }
    }
    document.addEventListener('keydown', keydown)
    return () => document.removeEventListener('keydown', keydown)
  }, [selection, update, cancelSelection, findGame])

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
    const selected = selection?.has(game.id)
    const showLeft = played && (left || order.value === 'remaining')
    const minutesLeft = showLeft ? timeLeft(game, times[game.title]) : undefined
    const minutes = minutesLeft ?? (played ? game.minutes : game.status !== 'Beaten' ? estimate : undefined)
    const label = minutesLeft ? ' left' : played ? ' played' : ' story'
    const time = minutes && (board ? duration(minutes) : compactTime(minutes))
    return (
      <motion.article layout="position" layoutDependency={index} key={game.id} className="game" data-selected={selected}>
        <button className="game-open" aria-label={(selection ? 'Select ' : 'Open ') + game.title}
          aria-pressed={selected} onClick={() => choose(game)}>
          <span className="poster" onPointerMove={board ? undefined : tiltCover}>
            <Cover game={game}/>
            {!board && !selection && (!!game.total || game.notes || game.review) && <span className="game-badges">
              {!!game.total && <span title={game.platform === 'PSN' ? 'Trophies' : 'Achievements'}>
                <Trophy size={14}/>{game.earned ?? 0}/{game.total}
              </span>}
              {game.notes && <NotebookPen size={15} aria-label="Has notes"/>}
              {game.review && <span><Star size={14}/>{game.review.rating}</span>}
            </span>}
          </span>
          <span className="title-line">
            <span className="game-title" title={game.title}>{game.title}</span>
            <span className="platform" title={game.platform}><PlatformIcon platform={game.platform}/></span>
          </span>
          {selection && <span className="checkmark">{selected && <Check size={15}/>}</span>}
        </button>
        <span className="time" title={minutes ? duration(minutes) + label : undefined}>
          {time && (played && !minutesLeft ? time : time + label)}
        </span>
        {selection ? <GameStatus status={game.status}/> :
          <StatusSelect className="quick-status" game={game} label={'Status of ' + game.title}
            value={game.statusMode === 'auto' ? 'auto' : game.status} disabled={busy}
            onChange={value => change([game.id], value as Choice)}>
            <GameStatus status={game.status}/>
          </StatusSelect>}
        {!selection && !board && <button className="game-lists icon-btn" title="Add to list" aria-label={'Lists for ' + game.title}
          onClick={() => lists.open({type: 'assign', games: [game]})}><ListPlus size={17}/></button>}
        {!selection && <button className="favorite" title={game.favorite ? "Remove from favorites" : "Add to favorites"} aria-label={'Favorite ' + game.title} aria-pressed={game.favorite}
          onClick={() => toggleFavorite(game)}>
          <FavoriteHeart active={game.favorite}/>
        </button>}
        {board && !selection && <button className="hide-game" aria-label={'Archive ' + game.title}
          title="Archive game" disabled={busy} onClick={() => apply(() => hide([game]))}><Archive size={16}/></button>}
      </motion.article>
    )
  }

  const cleanupButton = cleanUp && <button className="tool cleanup" onClick={cleanUp} aria-haspopup="dialog">
    <BrushCleaning size={17}/>Clean up
  </button>
  const addButton = <button className="btn primary library-add" aria-label="Add game" onClick={add}><Plus size={17}/>Add game</button>

  if (home) return <section className="collection home-shelves">
    <Shelves games={games} featured={featured} edit={edit}>
      <div className="shelf-actions">
        <button className="tool" aria-label="Search games" title="Search games (/)" aria-keyshortcuts="/ Meta+k Control+k"
          onClick={findGame}><Search size={18}/><span>Search library</span></button>
        <button className="tool" onClick={browse}><LayoutGrid size={16}/>All games</button>
        {addButton}
      </div>
    </Shelves>
    <footer className="shelf-tools">
      <button className="tool" onClick={() => lists.open(lists.views.length ? {type: 'browse'} : {type: 'edit'})}>
        <Layers size={16}/>Lists
      </button>
      <button className="tool" onClick={importGames}><CloudDownload size={16}/>Import games</button>
      {progress && <button className="tool" disabled={progress.busy} onClick={progress.sync}>
        <RefreshCw size={16} className={progress.busy ? 'syncing' : ''}/>{progress.busy ? 'Syncing…' : 'Sync progress'}
      </button>}
      {cleanupButton}
      {!!hiddenCount && <button className="tool" onClick={showHidden}><Archive size={16}/>Archive</button>}
    </footer>
  </section>

  const items = visible.slice(0, shown)
  const activeFilters = [platform, genre, left].filter(Boolean).length
  const dataNotice = listDataNotice(active?.list.rules, lists.library)
  const rules = (activeFilters || favorites || search.trim() || scope !== 'All') ? {
    title: search.trim() || undefined, tag: genre || undefined, platform: platform || undefined,
    status: scope === 'All' ? undefined : scope, favorites: favorites || undefined, hoursLeft: Number(left) || undefined,
  } : undefined
  return (
    <section className="collection">
      <div className="library-controls">
        <div className="collection-top">
          {!!games.length && <button className="icon-btn home-link" aria-label="Back to shelves" title="Back to shelves" onClick={query.home}>
            <ArrowLeft size={20}/>
          </button>}
          <h2>Library <span aria-live="polite">{visible.length}</span></h2>
          <form className="search library-search" role="search" onSubmit={event => {
            event.preventDefault()
            searchField.current?.blur()
            event.currentTarget.closest('.collection')?.scrollIntoView()
          }}>
            <Search size={16}/>
            <input type="search" enterKeyHint="search" aria-label="Search games" aria-keyshortcuts="/ Meta+k Control+k"
              placeholder="Search" value={search} ref={searchField}
              onChange={event => update({q: event.target.value})} />
            {search ? <button type="button" aria-label="Clear search" onClick={() => {update({q: ''}); searchField.current?.focus()}}>
              <X size={16}/></button> : <kbd>{navigator.userAgent.includes('Mac') ? '⌘ K' : 'Ctrl K'}</kbd>}
          </form>
          <div className="library-actions">
            {cleanupButton}
            {addButton}
            <Menu.Root modal={false}>
              <Menu.Trigger ref={menuButton} className="tool more-actions" aria-label="Library actions" title="Library actions">
                {progress?.busy ? <RefreshCw size={18} className="syncing"/> : <Ellipsis size={21}/>}
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Positioner className="library-menu-position" align="end" sideOffset={6} collisionPadding={10}>
                  <Menu.Popup className="library-menu dropdown-menu">
                    <Menu.Item onClick={() => lists.open(lists.views.length ? {type: 'browse'} : {type: 'edit'})}>
                      <Layers size={16}/>Lists
                    </Menu.Item>
                    {rules && !active && <Menu.Item onClick={() => lists.open({type: 'edit', rules, ids: visible.map(game => game.id)})}>
                      <ListPlus size={16}/>Save as list
                    </Menu.Item>}
                    <Menu.Item disabled={!selection && (!visible.length || busy)}
                      onClick={selection ? cancelSelection : () => setSelection(new Set())}>
                      <SquareCheck size={16}/>{selection ? 'Cancel selection' : 'Select games'}
                    </Menu.Item>
                    <Menu.Item onClick={() => update({view: board ? 'covers' : 'board'})}>
                      {board ? <><LayoutGrid size={16}/>Cover view</> : <><Columns3 size={16}/>Board view</>}
                    </Menu.Item>
                    <Menu.Separator/>
                    <Menu.Item onClick={importGames}><CloudDownload size={16}/>Import games</Menu.Item>
                    {progress && <Menu.Item disabled={progress.busy} onClick={progress.sync}>
                      <RefreshCw size={16}/>{progress.busy ? 'Syncing…' : 'Sync progress'}
                    </Menu.Item>}
                    {!!hiddenCount && <Menu.Item onClick={showHidden}>
                      <Archive size={16}/>Archive <small className="push">{hiddenCount}</small>
                    </Menu.Item>}
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.Root>
          </div>
        </div>
        <ListBar lists={lists}/>
        <div className="library-tabs">
          <div className="scopes" role="group" ref={tabs} aria-label="Filter by status">
            {scopes.map(({value, count}) =>
              <button key={value} aria-pressed={scope === value} onClick={() => setScope(value)}
                title={count + (count === 1 ? ' game' : ' games')}>
                {scope === value && <ActiveMark group="library-status"/>}
                {value === 'All' ? 'All games' : value}<small aria-hidden="true">{count}</small>
              </button>
            )}
          </div>
          <button className="tool favorites" aria-label="Favorites" title="Favorites" aria-pressed={favorites}
            onClick={() => update({favorites: favorites ? '' : '1'})}>
            <Heart size={16} fill={favorites ? 'currentColor' : 'none'}/><span>Favorites</span>
          </button>
          <button className="tool filters" aria-label="Sort and filter" title="Sort and filter" aria-haspopup="dialog"
            data-active={!!(activeFilters || order.value)} onClick={() => setFilters(true)}>
            <SlidersHorizontal size={16}/><span>Sort & filter</span>{activeFilters || null}
          </button>
          {!board && <button className="tool mobile-layout" aria-label={covers ? 'List view' : 'Cover view'}
            onClick={() => update({view: covers ? 'all' : 'covers'})}>
            {covers ? <List size={19}/> : <LayoutGrid size={17}/>}
          </button>}
        </div>
        {filters && <Modal close={() => setFilters(false)}>
          <div className="stack library-filters">
            <h2 id="dialog-title">Sort & filter</h2>
            <div className="field">Sort by
              <Dropdown label="Sort games" options={orders} value={order.value} onChange={sort => update({sort})}/>
            </div>
            <div className="field">Platform
              <PlatformSelect label="Platform" value={platform} choices={[...platformChoices].sort()} onChange={platform => update({platform})}/>
            </div>
            <div className="field">Genre or tag
              <Dropdown label="Genre or tag" value={genre} onChange={genre => update({genre})} options={genres}/>
            </div>
            <div className="field">Time left
              <Dropdown label="Time left" value={left} options={timeOptions} onChange={left => update({left})}/>
            </div>
            <div className="row">
              <button className="link" disabled={!activeFilters && !order.value} onClick={() => update({platform: '', genre: '', left: '', sort: ''})}>
                Reset
              </button>
              <button className="btn primary push" onClick={() => setFilters(false)}>
                Show {visible.length} {visible.length === 1 ? 'game' : 'games'}
              </button>
            </div>
          </div>
        </Modal>}
        {selection && <div className="bulk" role="group" aria-label="Bulk actions">
          <strong aria-live="polite">{selectedGames.length} selected</strong>
          <button autoFocus disabled={!visible.length || busy} onClick={() => setSelection(new Set(allSelected ? [] : visible.map(game => game.id)))}>
            {allSelected ? 'Deselect all' : 'Select all ' + visible.length}
          </button>
          <StatusSelect label="Set status for selected games" disabled={!selectedGames.length || busy} value=""
            onChange={value => change(selectedGames.map(game => game.id), value as Choice)}>Set status</StatusSelect>
          <button className="btn bulk-lists" aria-label="Add to list" disabled={!selectedGames.length || busy}
            onClick={() => lists.open({type: 'assign', games: selectedGames, done: cancelSelection})}>
            <ListPlus size={16}/>Add to list
          </button>
          <button className="btn bulk-hide" aria-label="Archive selected games" disabled={!selectedGames.length || busy}
            onClick={() => apply(() => hide(selectedGames))}>
            <Archive size={15}/><span>Archive</span>
          </button>
          <button className="icon-btn" aria-label="Cancel selection" title="Cancel selection"
            onClick={cancelSelection}><X size={16}/></button>
        </div>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {dataNotice === null ? <Skeleton view="lines"/> : dataNotice && <p className="muted list-notice" role="status">{dataNotice}</p>}
      {!visible.length && !dataNotice && (
        <div className="empty stack">
          {active && !source.length ? <>
            <h3>{active.list.rules ? 'No games match this list' : 'No games in this list yet'}</h3>
            <button className="link" onClick={() => lists.open({type: 'edit', list: active.list, chooseGames: !active.list.rules})}>
              {active.list.rules ? 'Edit rules' : 'Add games to this list'}
            </button>
          </> : games.length ? <><h3>No matching games</h3><button className="link" onClick={() => {
            update({q: '', platform: '', genre: '', left: '', status: '', favorites: ''})
          }}>Clear filters</button></> :
            hiddenCount ? <><h3>All your games are archived</h3>
              <button className="link" onClick={showHidden}>Open archive</button></> :
            <><h3>Your library is empty</h3><p>Import your games from Steam or PlayStation, or add one to start.</p>
              <button className="btn primary" onClick={add}><Plus size={16}/>Add your first game</button></>}
        </div>
      )}
      {items.length > 0 && (board ?
        <Board games={visible} scope={scope} renderGame={renderGame} selecting={!!selection} change={change}/> :
        <div className={covers ? 'shelf' : 'shelf library-list'}>{items.map(renderGame)}</div>)}
      {!board && visible.length > shown &&
        <button className="btn more" onClick={() => setShown(shown + 120)}>Show more games</button>}
    </section>
  )
}
