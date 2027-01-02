import { Skeleton } from './Skeleton'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownUp, CalendarDays, Dices, Globe, RefreshCw, Search, ThumbsDown, X } from 'lucide-react'
import { catalog } from '../catalog'
import { sources, type Game, type Platform, type Source } from '../shared'
import { upcoming } from '../upcoming'
import { asWish, lookup, releaseDate, sameGame, type Wish } from '../wishlist'
import { ActionMenu } from './ActionMenu'
import { Dropdown, PlatformSelect } from './Dropdown'
import { matchesTitle } from './games'
import { PixelIcon } from './PixelIcon'
import { searchStore } from './StoreSearch'
import { GameInfo, GameLink, StoreCover } from './GameInfo'
import { useRecommendations } from './Recommendations'
import { StoreRegions } from './StoreRegions'
import type { RegionControl } from './useStoreRegions'
import { storeLinks, usePrices } from './WishPrices'
import { Modal, PlatformIcon } from './ui'
import './wishlist.css'

type Props = {
  games: Game[]
  wishlist: Wish[]
  preparing: boolean
  regions: RegionControl
  change: (wish: Wish, add: boolean) => Promise<void>
  acquire: (wish: Wish, platform: Platform) => Promise<void>
  edit: (game: Game) => void
}

const released = catalog.map(asWish)
const stores = sources.map(value => ({value, label: value, icon: <PlatformIcon platform={value}/>}))
const sortKey = 'backlog.wishlist.sort'
const sorts = [
  {value: 'new', label: 'Recently added'},
  {value: 'recommended', label: 'Recommended'},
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
  const local: Wish[] = store === 'PSN' ? [] : [...upcoming, ...released].filter(game => matchesTitle(game.title, query))
  for (const game of [...local, ...matches]) {
    const index = results.findIndex(other => sameGame(other, game))
    if (index < 0) results.push(game)
    else if (game.release) results[index] = {...results[index], release: game.release}
  }
  let added = 0
  for (const game of games) {
    if (game.hidden || !matchesTitle(game.title, query) || results.some(item => sameGame(item, game))) continue
    results.push({title: game.title, cover: game.cover, genre: game.genre})
    if (++added === 6) break
  }
  return results
}

export default function Wishlist({games, wishlist, preparing, regions, change, acquire, edit}: Props) {
  const [text, setText] = useState('')
  const [store, setStore] = useState<Source>('Steam')
  const [preference, setPreference] = useState(() => {
    try {
      return localStorage.getItem(sortKey)
    } catch {
      return null
    }
  })
  const {match: recommendation, canRank, byRecommendation, picks, watch, dismiss, known, isDismissed, isUpcoming} = useRecommendations()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moving, setMoving] = useState<{wish: Wish, platform?: Platform}>()
  const [editingRegions, setEditingRegions] = useState(false)
  const [picked, setPicked] = useState<Wish>()
  const pricing = usePrices(wishlist, regions.settings)
  const loadingPrices = pricing.loading && !regions.failed
  const countries = pricing.regions
  const regionLabel = countries && (countries.Steam === countries.PSN ? countries.Steam : countries.Steam + ' / ' + countries.PSN)
  const regionTitle = countries ? 'Steam (' + countries.Steam + '), PSN (' + countries.PSN + ')' : 'Store regions'
  const options = preparing || wishlist.some(canRank) ? sorts : sorts.filter(option => option.value !== 'recommended')
  const sort = options.find(option => option.value === preference) ?? sorts[0]
  const priceSort = !['new', 'old', 'title', 'recommended'].includes(sort.value)
  const sorting = priceSort ? loadingPrices : sort.value === 'recommended' && preparing
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function revealWish() {
      if (!location.hash.startsWith('#wish-')) return
      let id: string
      try { id = decodeURIComponent(location.hash.slice(1)) } catch { return }
      setText('')
      if (sorting) return
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({block: 'center'}))
    }
    revealWish()
    window.addEventListener('hashchange', revealWish)
    return () => window.removeEventListener('hashchange', revealWish)
  }, [sorting])
  const title = text.trim()
  const term = title.toLowerCase()
  const {result, retry} = useStoreSearch(term, store)
  const manual = {title, cover: '', platform: store}
  const owned = useMemo(() => lookup([...games.filter(game => !game.hidden), ...games.filter(game => game.hidden)]), [games])
  const results = term ? matchingGames(term, wishlist, store, result?.games ?? [], games).filter(item => !owned(item)?.hidden) : []
  const saved = useMemo(() => lookup(wishlist), [wishlist])
  const playable = wishlist.filter(item => {
    const prices = pricing.get(item)
    if (!prices && loadingPrices) return false
    return !owned(item) && !isDismissed(item) && !(prices?.upcoming ?? (isUpcoming(item) || releaseDate(item.release)))
  })
  const suggest = (wish: Wish) => !known(wish) && !owned(wish) && !saved(wish)
  const coming = term ? [] : watch.filter(suggest).slice(0, 6).map(asWish)
  const candidates = picks.length ? picks.map(asWish) : released
  const available = term ? [] : candidates.filter(suggest).slice(0, 6)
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

  function shelf(items: Wish[], explain = false) {
    return <div className="wish-grid game-panel">
      {items.map(item => {
        const wish = saved(item)
        const prices = wish && pricing.get(wish)
        const links = storeLinks(prices)
        const offers = sources.flatMap(store => {
          const offer = prices?.[store]
          return offer ? [{store, ...offer}] : []
        })
        const inLibrary = owned(item)
        const reason = explain && recommendation(item)?.reason
        const canDismiss = explain && !isDismissed(item)
        const date = releaseDate((item.appId && prices?.releaseLabel) || item.release)
        const release = prices?.upcoming === false ? undefined : date
        const detail = date ? 'Released' : !reason && (item.genre || item.platform)
        const pending = wish && !prices && loadingPrices
        const failed = wish && !pending && (!prices || prices.failed)
        const action = inLibrary
          ? {label: 'Open in library', icon: <PixelIcon name="library"/>, onClick: () => edit(inLibrary)}
          : wish
            ? {label: 'Move to library', icon: <PixelIcon name="library"/>, onClick: () => startMove(wish)}
            : {label: 'Add to wishlist', icon: <PixelIcon name="plus"/>, onClick: () => run(() => change(item, true))}
        return <article className="wish" key={item.appId ?? item.title} id={wish ? 'wish-' + wish.title : undefined}>
          <GameLink game={item} className="wish-item" storeLinks={links} actions={close =>
            <div className="row">
              <button className="btn primary" disabled={busy} onClick={() => { close(); action.onClick() }}>
                {action.icon}{action.label}
              </button>
            </div>}>
            <PixelIcon name="cursor" size={16}/>
            <span className="poster"><StoreCover game={item}/></span>
            <span className="wish-details">
              <b className="wish-name" dir="auto" title={item.title}>{item.title}</b>
              {inLibrary ? <span className="wish-state"><PixelIcon name="library" size={14}/>In library</span> :
                wish && term && <span className="wish-state"><PixelIcon name="bookmark" size={14}/>Saved</span>}
              {!inLibrary && (release ? <span className="wish-date muted">
                <CalendarDays size={14}/><span>{release}</span>
              </span> : detail && <span className="wish-genre muted">{detail}</span>)}
              {reason && <span className="muted">{reason}</span>}
              {pending ? <span className="wish-offers skeleton" aria-label="Loading prices" aria-busy="true"><i/><i/></span> :
              wish && <span className="wish-offers">
                {offers.map(({store, current, sale}) => <span key={store} title={current}>
                  <PlatformIcon platform={store}/><strong>{current}</strong>
                  {sale && <><b>−{sale.percent}%</b><s>{sale.original}</s></>}
                </span>)}
                {failed ? <span className="muted">Price unavailable</span> : !links && <span className="muted">No price listed</span>}
              </span>}
            </span>
          </GameLink>
          <ActionMenu label={'Actions for ' + item.title} className="wish-menu" items={[
            (wish || inLibrary) && {...action, disabled: busy},
            ...offers.map(({store, url}) => ({
              label: store === 'Steam' ? 'View on Steam' : 'PlayStation Store',
              icon: <PlatformIcon platform={store}/>, href: url,
            })),
            failed && {label: 'Retry prices', icon: <RefreshCw size={16}/>, onClick: regions.failed ? regions.retry : pricing.retry},
            canDismiss && {
              label: 'Not interested', icon: <ThumbsDown size={16}/>, disabled: busy,
              onClick: () => run(() => dismiss(item)),
            },
            wish && {
              label: 'Remove from wishlist', icon: <X size={16}/>, disabled: busy, danger: true,
              onClick: () => run(() => change(wish, false)),
            },
          ]}/>
          {!wish && !inLibrary && <button className="btn wish-add" disabled={busy}
            aria-label={'Add ' + item.title + ' to wishlist'} onClick={action.onClick}>
            <PixelIcon name="plus" size={14}/>Add
          </button>}
        </article>
      })}
    </div>
  }

  function savedShelf() {
    if (sorting) return <div className="wish-grid game-panel" role="status" aria-label="Sorting wishlist" aria-busy="true">
      {wishlist.map(item => <div key={item.appId ?? item.title} className="wish wish-item skeleton">
        <i className="poster"/>
        <span className="wish-details"><i/><i/><span className="wish-offers"><i/><i/></span></span>
      </div>)}
    </div>
    if (sort.value === 'recommended') return shelf(wishlist.toSorted(byRecommendation), true)
    return shelf(sortedWishes(wishlist, sort.value, pricing.get))
  }

  return (
    <div className="wishlist" data-price-sort={(!term && priceSort) || undefined}>
      <div className="wish-heading">
        <div className="wish-title row">
          <h1 className="section-title"><PixelIcon name="bookmark" size={24}/>Wishlist <span>{wishlist.length}</span></h1>
          <button className="tool" onClick={() => setEditingRegions(true)} title={regionTitle}
            aria-label={'Store regions' + (countries ? ', ' + regionTitle : '')} aria-haspopup="dialog">
            <Globe size={16}/><span>{regionLabel || 'Regions'}</span>
          </button>
          {!term && wishlist.length > 0 && <button className="btn" disabled={busy || !playable.length} onClick={pick}
            aria-label="Pick a game from wishlist" aria-busy={loadingPrices && !playable.length}
            title={playable.length ? 'Pick a game from wishlist' : loadingPrices ? 'Checking availability' : 'No games available to pick'}
            aria-haspopup="dialog">
            <Dices size={17}/><span>Pick for me</span>
            {loadingPrices && !playable.length && <span className="skeleton"><i/></span>}
          </button>}
        </div>
        <div className="wish-tools row">
          <div className="wish-search row">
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
            <Dropdown label="Search store" value={store} options={stores} onChange={value => setStore(value as Source)}/>
          </div>
          {!term && wishlist.length > 1 && <Dropdown label="Sort wishlist" className={sort.value === 'new' ? 'wish-sort' : 'wish-sort active'} options={options}
            value={sort.value} onChange={value => {
              setPreference(value)
              try { localStorage.setItem(sortKey, value) } catch { return }
            }}>
            <ArrowDownUp size={16}/><span>{sort.value === 'new' ? 'Sort' : sort.label}</span>
          </Dropdown>}
        </div>
      </div>
      {error && !moving && <p className="error" role="alert">{error}</p>}
      {term ? <section>
        <h2>Search results</h2>
        {results.length > 0 && shelf(results)}
        {!result && <Skeleton view="rows"/>}
        {result?.failed && <p className="muted" role="status">
          {store} search is unavailable. <button className="link" onClick={retry}>Try again</button>
        </p>}
        {result && !result.failed && !results.length && <p className="muted" role="status">No matching games found.</p>}
        {!exact && !owned(manual) && !saved(manual) &&
          <button className="wish-manual link row" disabled={busy} onClick={() => run(() => change(manual, true))}>
            <PixelIcon name="plus"/><span>Add “<bdi>{title}</bdi>” manually</span>
          </button>}
      </section> : <>
        {wishlist.length > 0 && savedShelf()}
        {preparing ? <Skeleton view="rows"/> : (coming.length > 0 || available.length > 0) && <div className="wish-shop">
          {available.length > 0 && <section><h2><PixelIcon name="star"/>{picks.length ? 'Recommended for you' : 'Out now'}</h2>
            {shelf(available, picks.length > 0)}
          </section>}
          {coming.length > 0 && <section><h2><CalendarDays size={18}/>Upcoming games</h2>{shelf(coming, true)}</section>}
        </div>}
      </>}
      {editingRegions && <Modal close={() => setEditingRegions(false)}>
        <StoreRegions control={regions} close={() => setEditingRegions(false)}/>
      </Modal>}
      {picked && <Modal close={() => setPicked(undefined)}>
        <GameInfo key={picked.appId ?? picked.title} game={picked} storeLinks={storeLinks(pricing.get(picked))}>
          <div className="row">
            {playable.length > 1 && <button className="btn" onClick={pick}><Dices size={16}/>Pick again</button>}
            <button className="btn primary" onClick={() => startMove(picked)}><PixelIcon name="library"/>Move to library</button>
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
