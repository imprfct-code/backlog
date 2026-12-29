import { Skeleton } from './Skeleton'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownUp, ArrowRight, BookmarkPlus, CalendarDays, Dices, Globe, LibraryBig, Plus, Search, X } from 'lucide-react'
import { catalog } from '../catalog'
import type { Game, Platform } from '../shared'
import { upcoming } from '../upcoming'
import { lookup, sameGame, type Wish } from '../wishlist'
import type { Source } from './Connections'
import { Dropdown, PlatformSelect } from './Dropdown'
import { matchesTitle } from './games'
import { searchStore, StorePicker } from './StoreSearch'
import { GameInfo, GameLink, StoreCover } from './GameInfo'
import { StoreRegions } from './StoreRegions'
import type { RegionControl } from './useStoreRegions'
import { storeLinks, usePrices } from './WishPrices'
import { Modal } from './ui'
import './wishlist.css'

type Props = {
  games: Game[]
  hidden: number[]
  wishlist: Wish[]
  regions: RegionControl
  change: (wish: Wish, add: boolean) => Promise<void>
  acquire: (wish: Wish, platform: Platform) => Promise<void>
  edit: (game: Game) => void
}

const released: Wish[] = catalog.map(({appId, title, cover, genre}) => ({appId, title, cover, genre}))
const date = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeZone: 'UTC'})
const sortKey = 'backlog.wishlist.sort'
const sorts = [
  {value: 'new', label: 'Recently added'},
  {value: 'old', label: 'Oldest added'},
  {value: 'title', label: 'Title A–Z'},
  {value: 'discount', label: 'Biggest discount'},
  {value: 'release', label: 'Releasing soon'},
  {value: 'steam-low', label: 'Steam price ↑', hint: 'Low to high'},
  {value: 'steam-high', label: 'Steam price ↓', hint: 'High to low'},
  {value: 'psn-low', label: 'PSN price ↑', hint: 'Low to high'},
  {value: 'psn-high', label: 'PSN price ↓', hint: 'High to low'},
]

function sortedWishes(items: Wish[], sort: string, prices: ReturnType<typeof usePrices>['get']) {
  if (sort === 'new') return items
  if (sort === 'old') return items.toReversed()
  if (sort === 'title') return items.toSorted((a, b) => a.title.localeCompare(b.title, 'en', {numeric: true}))
  function rank(item: Wish) {
    const offers = prices(item)
    if (sort === 'discount') return -Math.max(offers?.Steam?.sale?.percent ?? 0, offers?.PSN?.sale?.percent ?? 0)
    if (sort === 'release') {
      const release = offers?.release ?? Date.parse(item.release ?? '') / 1000
      return offers?.upcoming !== false && release > Date.now() / 1000 ? release : Infinity
    }
    const amount = offers?.[sort.startsWith('steam') ? 'Steam' : 'PSN']?.amount
    if (amount === undefined) return Infinity
    return sort.endsWith('high') ? -amount : amount
  }
  return items.map(item => ({item, rank: rank(item)})).sort((a, b) => a.rank - b.rank).map(entry => entry.item)
}

function releaseDate(release?: string) {
  if (!release || !/^\d{4}-\d\d-\d\d$/.test(release)) return release
  const day = new Date(release)
  return day.getTime() > Date.now() ? date.format(day) : undefined
}

function useStoreSearch(term: string, platform: Source) {
  const [result, setResult] = useState<{term: string, platform: Source, games: Wish[], failed?: boolean}>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!term) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const games = await searchStore(term, platform)
        if (active) setResult({term, platform, games})
      } catch {
        if (active) setResult({term, platform, games: [], failed: true})
      }
    }, 350)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [term, platform, attempt])
  function retry() {
    setResult(undefined)
    setAttempt(value => value + 1)
  }
  return {result: result?.term === term && result.platform === platform ? result : undefined, retry}
}

function matchingGames(query: string, wishlist: Wish[], store: Source, matches: Wish[], games: Game[]) {
  const results = wishlist.filter(game => matchesTitle(game.title, query))
  const local = store === 'PSN' ? [] : [...upcoming, ...released].filter(game => matchesTitle(game.title, query))
  for (const game of [...local, ...matches]) {
    const index = results.findIndex(other => sameGame(other, game))
    if (index < 0) results.push(game)
    else if (game.release && !results[index].release) results[index] = {...results[index], release: game.release}
  }
  let added = 0
  for (const game of games) {
    if (game.hidden || !matchesTitle(game.title, query) || results.some(item => sameGame(item, game))) continue
    results.push({title: game.title, cover: game.cover, genre: game.genre})
    if (++added === 6) break
  }
  return results
}

export default function Wishlist({games, hidden, wishlist, regions, change, acquire, edit}: Props) {
  const [text, setText] = useState('')
  const [store, setStore] = useState<Source>('Steam')
  const [sort, setSort] = useState(() => {
    try {
      const saved = localStorage.getItem(sortKey)
      return sorts.find(option => option.value === saved) ?? sorts[0]
    } catch {
      return sorts[0]
    }
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moving, setMoving] = useState<{wish: Wish, platform?: Platform}>()
  const [editingRegions, setEditingRegions] = useState(false)
  const [picked, setPicked] = useState<Wish>()
  const pricing = usePrices(wishlist, regions.settings)
  const countries = pricing.regions
  const regionLabel = countries && (countries.Steam === countries.PSN ? countries.Steam : countries.Steam + ' / ' + countries.PSN)
  const regionTitle = countries ? 'Steam · ' + countries.Steam + '   PSN · ' + countries.PSN : 'Store regions'
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function revealWish() {
      if (!location.hash.startsWith('#wish-')) return
      let id: string
      try { id = decodeURIComponent(location.hash.slice(1)) } catch { return }
      setText('')
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({block: 'center'}))
    }
    revealWish()
    window.addEventListener('hashchange', revealWish)
    return () => window.removeEventListener('hashchange', revealWish)
  }, [])
  const title = text.trim()
  const term = title.toLowerCase()
  const {result, retry} = useStoreSearch(term, store)
  const manual = {title, cover: '', platform: store}
  const owned = useMemo(() => lookup([...games.filter(game => !game.hidden), ...games.filter(game => game.hidden)]), [games])
  const results = term ? matchingGames(term, wishlist, store, result?.games ?? [], games).filter(item => !owned(item)?.hidden) : []
  const saved = useMemo(() => lookup(wishlist), [wishlist])
  const playable = wishlist.filter(item => {
    const prices = pricing.get(item)
    if (!prices && !pricing.failed && !regions.failed) return false
    return !owned(item) && !(prices?.upcoming ?? releaseDate(item.release))
  })
  const suggest = (wish: Wish) => !owned(wish) && !saved(wish) && !hidden.includes(wish.appId ?? 0)
  const coming = term ? [] : upcoming.filter(item => (!item.release || releaseDate(item.release)) && suggest(item))
  const available = term ? [] : released.filter(suggest).slice(0, 6)
  const exact = results.some(item => sameGame(item, manual))
  const match = term && !exact ? owned(manual) : undefined
  if (match && !match.hidden && !results.some(item => sameGame(item, match))) results.unshift(match)

  function clear() {
    setText('')
    input.current?.focus()
  }

  function pick() {
    const choices = playable.filter(item => item !== picked)
    setPicked(choices[Math.floor(Math.random() * choices.length)])
  }

  function startMove(wish: Wish) {
    setPicked(undefined)
    setError('')
    setMoving({wish, platform: wish.platform})
  }

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not update your wishlist.')
    } finally {
      setBusy(false)
    }
  }

  function cancelMove() {
    if (busy) return
    setMoving(undefined)
    setError('')
  }

  function moveToLibrary() {
    if (!moving?.platform) return
    const {wish, platform} = moving
    void run(async () => {
      await acquire(wish, platform)
      setMoving(undefined)
    })
  }

  function shelf(items: Wish[]) {
    return <div className="wish-grid">
      {items.map(item => {
        const wish = saved(item)
        const prices = wish && pricing.get(wish)
        const links = storeLinks(prices)
        const inLibrary = owned(item)
        const release = prices?.upcoming === false ? undefined : releaseDate(item.release)
        return <article className="wish" key={item.appId ?? item.title} id={wish ? 'wish-' + wish.title : undefined}>
          <GameLink game={item} className="poster" storeLinks={links}><StoreCover game={item}/></GameLink>
          <div>
            <h3 dir="auto"><GameLink game={item} storeLinks={links}>{item.title}</GameLink></h3>
            {release ? <p className="wish-date muted">
              <CalendarDays size={14}/><span>{release}</span>
            </p> : (item.genre || item.platform) && <p className="muted">{item.genre || item.platform}</p>}
            {links}
            {prices && !links && !prices.failed && <p className="muted">No price available</p>}
            {wish && !prices && !pricing.failed && !regions.failed &&
              <div className="skeleton wish-loading" aria-label="Loading prices" aria-busy="true"><i/><i/></div>}
            <div className="wish-actions">
              {inLibrary ? <button className="wish-owned" aria-haspopup="dialog" aria-label={'Open ' + inLibrary.title + ' in library'}
                onClick={() => edit(inLibrary)}><ArrowRight size={16}/>Open in library</button>
                : wish ? <button disabled={busy} aria-label={'Move ' + item.title + ' to library'} aria-haspopup="dialog"
                  onClick={() => startMove(wish)}><LibraryBig size={16}/>Move to library</button>
                : <button disabled={busy} aria-label={'Add ' + item.title + ' to wishlist'}
                  onClick={() => run(() => change(item, true))}><BookmarkPlus size={16}/>Add to wishlist</button>}
              {wish && <button className="icon-btn" disabled={busy} title="Remove from wishlist"
                aria-label={'Remove ' + item.title + ' from wishlist'} onClick={() => run(() => change(wish, false))}>
                <X size={17}/>
              </button>}
            </div>
          </div>
        </article>
      })}
    </div>
  }

  return (
    <div className="wishlist">
      <div className="wish-heading">
        <h1 className="section-title">Wishlist <span>{wishlist.length}</span></h1>
        <div className="search">
          <Search size={17}/>
          <input aria-label="Search games" placeholder="Find a game" value={text} ref={input}
            maxLength={100} enterKeyHint="search" onChange={event => setText(event.target.value)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape') clear()
              if (event.key === 'Enter') event.currentTarget.blur()
            }}/>
          {text && <button aria-label="Clear search" onClick={clear}><X size={16}/></button>}
        </div>
        <StorePicker value={store} onChange={setStore}/>
        <div className="wish-tools row push">
          {!term && wishlist.length > 1 && <Dropdown label="Sort wishlist" className="wish-sort" options={sorts}
            value={sort.value} onChange={value => {
              setSort(sorts.find(option => option.value === value) ?? sorts[0])
              try { localStorage.setItem(sortKey, value) } catch { return }
            }}>
            <ArrowDownUp size={16}/><span>{sort.value === 'new' ? 'Sort' : sort.label}</span>
          </Dropdown>}
          {!term && playable.length > 0 && <button className="btn" disabled={busy} onClick={pick}
            aria-label="Pick a game from wishlist" title="Pick a game from wishlist" aria-haspopup="dialog">
            <Dices size={17}/><span>Pick for me</span>
          </button>}
          <button className="tool" onClick={() => setEditingRegions(true)} title={regionTitle}
            aria-label={'Store regions' + (countries ? ', ' + regionTitle : '')} aria-haspopup="dialog">
            <Globe size={16}/>{regionLabel}
          </button>
        </div>
      </div>
      {(regions.failed || pricing.failed) && <p className="muted" role="status">
        Could not load all prices. <button className="link" onClick={regions.failed ? regions.retry : pricing.retry}>Try again</button>
      </p>}
      {error && !moving && <p className="error" role="alert">{error}</p>}
      {term ? <section>
        <h2>Search results</h2>
        {results.length > 0 && shelf(results)}
        {!result && <Skeleton view="rows"/>}
        {result?.failed && <p className="muted" role="status">
          {store} search is unavailable. <button className="link" onClick={retry}>Try again</button>
        </p>}
        {result && !result.failed && !results.length && <p className="muted" role="status">No matching games found.</p>}
        {!exact && suggest(manual) &&
          <button className="wish-manual link row" disabled={busy} onClick={() => run(() => change(manual, true))}>
            <Plus size={16}/><span>Add “<bdi>{title}</bdi>” manually</span>
          </button>}
      </section> : <>
        {wishlist.length > 0 ? shelf(sortedWishes(wishlist, sort.value, pricing.get)) : <p className="muted">
          {coming.length || available.length ? 'Search for a game or save one below.' : 'Search for a game to add it to your wishlist.'}
        </p>}
        {coming.length > 0 && <section><h2>Upcoming games</h2>{shelf(coming)}</section>}
        {available.length > 0 && <section><h2>Out now</h2>{shelf(available)}</section>}
      </>}
      {editingRegions && <Modal close={() => setEditingRegions(false)}>
        <StoreRegions control={regions} close={() => setEditingRegions(false)}/>
      </Modal>}
      {picked && <Modal close={() => setPicked(undefined)}>
        <GameInfo key={picked.appId ?? picked.title} game={picked} storeLinks={storeLinks(pricing.get(picked))}>
          <div className="row">
            {playable.length > 1 && <button className="btn" onClick={pick}><Dices size={16}/>Pick again</button>}
            <button className="btn primary" onClick={() => startMove(picked)}><LibraryBig size={16}/>Move to library</button>
          </div>
        </GameInfo>
      </Modal>}
      {moving && <Modal close={cancelMove}>
        <div className="stack wish-move" aria-busy={busy}>
          <div className="row">
            <span className="small-cover" aria-hidden="true"><StoreCover game={moving.wish}/></span>
            <div>
              <h2 id="dialog-title">Move to library</h2>
              <p dir="auto">{moving.wish.title}</p>
            </div>
          </div>
          <div className="field">Platform
            <PlatformSelect label="Platform" disabled={busy} value={moving.platform ?? ''}
              onChange={platform => {setError(''); setMoving({...moving, platform: platform as Platform})}}>
              {moving.platform ? undefined : <span>Choose a platform</span>}
            </PlatformSelect>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row">
            <button className="btn" disabled={busy} onClick={cancelMove}>Cancel</button>
            <button className="btn primary push" disabled={busy || !moving.platform} onClick={moveToLibrary}>
              {busy ? 'Moving…' : 'Move to library'}
            </button>
          </div>
        </div>
      </Modal>}
    </div>
  )
}
