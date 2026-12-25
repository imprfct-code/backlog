import * as motion from 'motion/react-m'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Clock3, Play, Plus, Shuffle } from 'lucide-react'
import { SceneDetails } from './SceneDetails'
import type { CatalogGame, Game, GameTimes } from '../shared'
import { Cover, Modal, PlatformIcon, tiltCover } from './ui'
import { duration, gameEstimate, matchesTitle, timeLeft } from './games'
import { localDate } from './plan'
import './scene.css'

type Props = {
  games: Game[]
  times: Record<string, GameTimes>
  discover: boolean
  featured: CatalogGame[]
  upNext?: Game
  open: (game: Game | CatalogGame) => void
  start: (game: Game) => Promise<void>
  add: () => void
  demo?: () => void
}

export function Landscape({url, isDusk}: {url: string, isDusk: boolean}) {
  return (
    <div className="landscape" aria-hidden="true">
      <div className="scenery" style={{backgroundImage: url ? 'url("' + url + '")' : 'none'}}>
        <SceneDetails key={url} url={url} isDusk={isDusk}/>
      </div>
    </div>
  )
}

function PlayingShelf({games, times, open, choose}: Pick<Props, 'games' | 'times' | 'open'> & {choose: ReactNode}) {
  const shelf = useRef<HTMLDivElement>(null)
  const [back, setBack] = useState(false)
  const [forward, setForward] = useState(false)

  function measure() {
    const rail = shelf.current
    if (!rail) return
    setBack(rail.scrollLeft > 1)
    setForward(rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 1)
  }

  useEffect(() => {
    const observer = new ResizeObserver(measure)
    observer.observe(shelf.current!)
    return () => observer.disconnect()
  }, [games.length])

  function scroll(direction: number) {
    const rail = shelf.current
    if (!rail || rail.children.length < 2) return
    const first = rail.children[0].getBoundingClientRect()
    const second = rail.children[1].getBoundingClientRect()
    rail.scrollBy({left: direction * (second.left - first.left)})
  }

  return <>
    <div className="playing-heading">
      <h1>Now playing</h1>
      {choose}
      {(back || forward) && <div className="shelf-arrows">
        <button className="icon-btn" aria-label="Previous game" disabled={!back} onClick={() => scroll(-1)}><ChevronLeft size={18}/></button>
        <button className="icon-btn" aria-label="Next game" disabled={!forward} onClick={() => scroll(1)}><ChevronRight size={18}/></button>
      </div>}
    </div>
    <motion.div layoutScroll className="playing-games" ref={shelf} onScroll={measure}>
      {games.map(game => {
        const left = timeLeft(game, times[game.title])
        const played = duration(game.minutes) + ' played'
        const remaining = left && '~' + duration(left > 90 ? Math.round(left / 60) * 60 : left) + ' left'
        return <motion.button layout="position" className="playing-game" key={game.id} title={game.title}
          aria-label={['Open ' + game.title, game.platform, played, remaining].filter(Boolean).join(', ')} onClick={() => open(game)}>
          <span className="case poster" onPointerMove={tiltCover}><Cover game={game}/></span>
          <span className="playing-title">{game.title}</span>
          <span className="feature-meta">
            <span><PlatformIcon platform={game.platform}/><span className="platform-name">{game.platform}</span></span>
            <span><Clock3 size={14}/>{played}</span>
          </span>
          {left && <span className="playing-progress" title={'Estimated time left for the main story: ' + duration(left)}>
            <span><span style={{width: game.minutes / (game.minutes + left) * 100 + '%'}}/></span>
            {remaining}
          </span>}
        </motion.button>
      })}
    </motion.div>
  </>
}

export function NowPlaying({games, times, discover, featured, upNext, open, start, add, demo}: Props) {
  const [query, setQuery] = useState<string>()
  const [shown, setShown] = useState(80)
  const [cursor, setCursor] = useState(() => Date.parse(localDate()) / 86_400_000)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const playing = games.filter(game => game.status === 'Playing').sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
  const showPlaying = !discover && playing.length > 0
  const active = discover ? featured[cursor % (featured.length || 1)] : upNext ?? games.find(game => game.status === 'Backlog')
  const activeKey = active && ('id' in active ? active.id : active.appId)
  const story = active && gameEstimate(active, times[active.title])?.minutes
  const options = query === undefined ? [] : games.filter(game =>
    game.status !== 'Playing' && matchesTitle(game.title, query))

  async function play(game: Game) {
    setBusy(true)
    setError('')
    try {
      await start(game)
      setQuery(undefined)
    } catch (err) {
      setError((err as Error).message)
    } finally { setBusy(false) }
  }

  const choose = playing.length < games.length ?
    <button className="choose" aria-label="Choose game" onClick={() => {setQuery('');setError('');setShown(80)}}><Plus size={15}/><span>Choose<span> game</span></span></button>
    : <button className="btn" onClick={add}><Plus size={15}/>Add game</button>

  return (
    <section className={showPlaying ? 'spotlight playing' : 'spotlight'} aria-label={discover ? 'Featured games' : 'Now playing'}>
      {showPlaying ? <PlayingShelf games={playing} open={open} times={times} choose={choose}/> : <>
        {active && <button className="case poster" key={activeKey} onPointerMove={tiltCover}
          onClick={() => open(active)} aria-label={'Open ' + active.title}>
          <Cover game={active}/>
        </button>}
        <div className="spotlight-text">
          <div className="feature-label">{discover ? "Tonight’s pick" : upNext ? 'Up next in your plan' : active ? 'Up next' : 'Now playing'}</div>
          <h1 key={activeKey} title={active?.title}>{active?.title ?? (discover ? 'Find another game' : games.length ? 'Nothing in progress' : 'Start your collection')}</h1>
          {active && <p className="feature-meta" key={'meta-' + activeKey}>
            {'platform' in active ? <span><PlatformIcon platform={active.platform}/>{active.platform}</span> : <span>{active.genre}</span>}
            {'minutes' in active && active.minutes > 0 && <span><Clock3 size={14}/>{duration(active.minutes)} played</span>}
            {story && <span>{duration(story)} main story</span>}
          </p>}
          <div className="feature-actions">
            {active && <button className="btn primary" disabled={busy} onClick={() => 'id' in active ? play(active) : open(active)}>
              {discover ? <>Game details<ChevronRight size={15}/></> : <><Play size={14}/>Start playing</>}
            </button>}
            {discover ? <>
              {!active && <button className="btn primary" onClick={add}><Plus size={15}/>Add game</button>}
              {featured.length > 1 && <button className="roll" title="Another pick" aria-label="Another pick"
                onClick={() => setCursor(cursor + 1 + Math.floor(Math.random() * (featured.length - 1)))}><Shuffle size={16}/></button>}
              {demo && <button className="demo-btn" onClick={demo}>Try the demo</button>}
            </> : choose}
          </div>
          {error && query === undefined && <p className="error">{error}</p>}
        </div>
      </>}
      {query !== undefined && <Modal close={() => setQuery(undefined)}>
        <div className="stack">
          <h2 id="dialog-title">Mark as playing</h2>
          <input aria-label="Find a game to play" placeholder="Search your library" autoFocus value={query} enterKeyHint="search"
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
            onChange={event => { setQuery(event.target.value); setShown(80) }}/>
          <div className="results" key={query}>
            {options.slice(0, shown).map(game => <button key={game.id} disabled={busy} onClick={() => play(game)}>
              <span className="mini"><Cover game={game}/></span>
              <span className="game-title">{game.title}</span>
              <span className="muted push">{game.platform}</span>
            </button>)}
            {options.length > shown && <button className="link" onClick={() => setShown(shown + 80)}>Show more games</button>}
            {!options.length && <p className="muted">No matching games.</p>}
          </div>
          {error && <p className="error">{error}</p>}
        </div>
      </Modal>}
    </section>
  )
}
