import { useEffect, useMemo, useRef, useState } from 'react'
import { BookmarkPlus, CalendarDays, Check, LibraryBig, Plus, Search, X } from 'lucide-react'
import { catalog } from '../catalog'
import type { Game } from '../shared'
import { upcoming } from '../upcoming'
import { lookup, sameGame, wishKeys, type Wish } from '../wishlist'
import { api } from './api'
import { Cover } from './ui'
import './wishlist.css'

type Props = {
  games: Game[]
  hidden: number[]
  wishlist: Wish[]
  change: (wish: Wish, add: boolean) => Promise<void>
  acquire: (wish: Wish) => Promise<void>
}

const released: Wish[] = catalog.map(({appId, title, cover, genre}) => ({appId, title, cover, genre}))
const date = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeZone: 'UTC'})

function releaseDate(release?: string) {
  if (!release || !/^\d{4}-\d\d-\d\d$/.test(release)) return release
  const day = new Date(release)
  return day.getTime() > Date.now() ? date.format(day) : undefined
}

function useSteamSearch(term: string) {
  const [result, setResult] = useState<{term: string, games: Wish[], failed?: boolean}>()
  useEffect(() => {
    if (!term) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const {games} = await api<{games: Wish[]}>('/api/search?q=' + encodeURIComponent(term))
        if (active) setResult({term, games})
      } catch {
        if (active) setResult({term, games: [], failed: true})
      }
    }, 350)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [term])
  return result?.term === term ? result : undefined
}

function matchingGames(query: string, wishlist: Wish[], steam: Wish[]) {
  const {titleKey} = wishKeys({title: query, cover: ''})
  const results = wishlist.filter(game => wishKeys(game).titleKey.includes(titleKey))
  const local = [...upcoming, ...released].filter(game => wishKeys(game).titleKey.includes(titleKey))
  for (const game of [...local, ...steam]) {
    const index = results.findIndex(other => sameGame(other, game))
    if (index < 0) results.push(game)
    else if (game.release && !results[index].release) results[index] = {...results[index], release: game.release}
  }
  return results
}

export default function Wishlist({games, hidden, wishlist, change, acquire}: Props) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const title = text.trim()
  const term = title.toLowerCase()
  const steam = useSteamSearch(term)
  const manual = {title, cover: ''}
  const owned = useMemo(() => lookup(games), [games])
  const results = term ? matchingGames(term, wishlist, steam?.games ?? []).filter(item => !owned(item)?.hidden) : []
  const saved = useMemo(() => lookup(wishlist), [wishlist])
  const suggest = (wish: Wish) => !owned(wish) && !saved(wish) && !hidden.includes(wish.appId ?? 0)
  const coming = term ? [] : upcoming.filter(item => (!item.release || releaseDate(item.release)) && suggest(item))
  const available = term ? [] : released.filter(suggest).slice(0, 6)
  const exact = results.some(item => sameGame(item, manual))
  const match = term && !exact ? owned(manual) : undefined
  const known = match?.hidden ? undefined : match

  function clear() {
    setText('')
    input.current?.focus()
  }

  async function run(action: () => Promise<void>) {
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

  function shelf(items: Wish[]) {
    return <div className="wish-grid">
      {items.map(item => {
        const wish = saved(item)
        const inLibrary = owned(item)
        const release = releaseDate(item.release)
        return <article className="wish" key={item.appId ?? item.title}>
          <span className="poster" aria-hidden="true"><Cover game={item}/></span>
          <div>
            <h3>{item.title}</h3>
            {release ? <p className="wish-date muted">
              <CalendarDays size={14}/>{release}
            </p> : item.genre && <p className="muted">{item.genre}</p>}
            <div className="wish-actions">
              {inLibrary ? <span className="wish-owned"><Check size={16}/>In library</span>
                : wish ? <button disabled={busy} aria-label={'Move ' + item.title + ' to library'}
                  onClick={() => run(() => acquire(wish))}><LibraryBig size={16}/>Move to library</button>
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
          <input aria-label="Search games" placeholder="Find a game to wishlist" value={text} ref={input}
            maxLength={100} onChange={event => setText(event.target.value)}
            onKeyDown={event => { if (event.key === 'Escape') clear() }}/>
          {text && <button aria-label="Clear search" onClick={clear}><X size={16}/></button>}
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {term ? <section>
        <h2>Search results</h2>
        {results.length > 0 && shelf(results)}
        {!steam && <p className="muted" role="status">Searching Steam…</p>}
        {steam?.failed && <p className="muted" role="status">Steam search is unavailable right now.</p>}
        {steam && !steam.failed && !results.length && !known && <p className="muted" role="status">No matching games found.</p>}
        {known && <p className="wish-owned"><Check size={16}/>{known.title} is in your library</p>}
        {!exact && suggest(manual) &&
          <button className="wish-manual link row" disabled={busy} onClick={() => run(() => change(manual, true))}>
            <Plus size={16}/>Add “{title}” manually
          </button>}
      </section> : <>
        {wishlist.length > 0 ? shelf(wishlist) : <p className="muted">
          {coming.length || available.length ? 'Search for a game or save one below.' : 'Search for a game to add it to your wishlist.'}
        </p>}
        {coming.length > 0 && <section><h2>Upcoming games</h2>{shelf(coming)}</section>}
        {available.length > 0 && <section><h2>Out now</h2>{shelf(available)}</section>}
      </>}
    </div>
  )
}
