import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Shuffle } from 'lucide-react'
import type { CatalogGame, Game, GameTimes } from '../shared'
import { Cover, Modal } from './ui'
import { duration } from './games'
import './scene.css'

type Props = {
  games: Game[]
  times: Record<string, GameTimes>
  discover: boolean
  featured: CatalogGame[]
  open: (game: Game | CatalogGame) => void
  start: (game: Game) => Promise<void>
  add: () => void
  demo?: () => void
}

export function WideArt({game}: {game: Game}) {
  const [failed, setFailed] = useState(false)
  const appId = game.platform === 'Steam' && game.externalId || /^\/covers\/(\d+)\.webp$/.exec(game.cover)?.[1]
  if (failed || !appId) return <Cover game={game}/>
  return <img alt="" loading="lazy" onError={() => setFailed(true)}
    src={'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/' + appId + '/library_hero.jpg'}/>
}

export function Landscape() {
  const [spark, setSpark] = useState(0)
  return (
    <div className="landscape" aria-hidden="true">
      <div className="scenery">
        <div className="embers"/>
        <div className="fire" onPointerDown={() => setSpark(n => n + 1)}>
          {spark > 0 && <span key={spark}>♥</span>}
        </div>
      </div>
    </div>
  )
}

export function NowPlaying({games, times, discover, featured, open, start, add, demo}: Props) {
  const [query, setQuery] = useState<string>()
  const [cursor, setCursor] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const strip = useRef<HTMLDivElement>(null)
  const playing = games.filter(game => game.status === 'Playing').sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
  const suggestions = games.filter(game => game.status === 'Backlog')
  const items = discover ? featured : playing.length ? playing : suggestions
  const index = cursor % (items.length || 1)
  const active = items[index]
  const story = active && times[active.title]?.main
  const options = query === undefined ? [] : games.filter(game =>
    game.status !== 'Playing' && game.title.toLowerCase().includes(query.trim().toLowerCase()))

  function select(next: number) {
    const i = (next + items.length) % items.length
    setCursor(i)
    strip.current?.children[i]?.scrollIntoView({block: 'nearest', inline: 'nearest'})
  }

  async function play(game: Game) {
    setBusy(true)
    setError('')
    try {
      await start(game)
      const next = [...playing, game].sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
      setCursor(next.indexOf(game))
      setQuery(undefined)
    } catch (err) {
      setError((err as Error).message)
    } finally { setBusy(false) }
  }

  return (
    <section className="spotlight" aria-label={discover ? 'Featured games' : 'Now playing'}>
      {active && <button className="case" key={active.title} onClick={() => open(active)} aria-label={'Open ' + active.title}>
        <span className="poster"><Cover game={active}/></span>
      </button>}
      <div className="spotlight-text">
        <div className="feature-label">
          <span className="blip"/>
          {discover ? "Tonight’s pick" : playing.length ? 'Now playing' : active ? 'Up next' : 'Now playing'}
          {items.length > 1 && !discover && !!playing.length && <span>{index + 1} / {items.length}</span>}
        </div>
        <h1 key={active?.title}>{active?.title ?? (games.length ? 'Nothing in progress' : 'Start your collection')}</h1>
        {active && <p>{'platform' in active ? active.platform : active.genre}
          {'minutes' in active && active.minutes > 0 && ' · ' + duration(active.minutes) + ' played'}
          {story && ' · ' + duration(story) + ' main story'}</p>}
        <div className="feature-actions">
          {active && <button className="btn primary" disabled={busy}
            onClick={() => !discover && !playing.length && 'id' in active ? play(active) : open(active)}>
            <span className="pixel-play"/>{!discover && !playing.length ? 'Start playing' : 'Game details'}
          </button>}
          {discover ? <>
            {items.length > 1 && <button className="roll" title="Another pick" aria-label="Another pick"
              onClick={() => select(index + 1 + Math.floor(Math.random() * (items.length - 1)))}><Shuffle size={16}/></button>}
            {demo && <button className="demo-btn" onClick={demo}>Try the demo</button>}
          </> : playing.length < games.length ?
            <button className="choose" onClick={() => {setQuery('');setError('')}}><Plus size={14}/>Choose game</button>
            : <button className="btn" onClick={add}><Plus size={15}/>Add game</button>}
        </div>
        {!discover && playing.length > 1 && <div className="feature-stepper">
          <button aria-label="Previous playing game" onClick={() => select(index-1)}><ChevronLeft size={18}/></button>
          <div className="playing-track" ref={strip}>
            {playing.map((game,i) => <button key={game.id} aria-label={'Show ' + game.title} title={game.title}
              aria-pressed={index === i} onClick={() => select(i)}><Cover game={game}/></button>)}
          </div>
          <button aria-label="Next playing game" onClick={() => select(index+1)}><ChevronRight size={18}/></button>
        </div>}
        {error && query === undefined && <p className="error">{error}</p>}
      </div>
      {query !== undefined && <Modal close={() => setQuery(undefined)}>
        <div className="stack">
          <h2 id="dialog-title">Mark as playing</h2>
          <input aria-label="Find a game to play" placeholder="Search your library" autoFocus value={query}
            onChange={event => setQuery(event.target.value)}/>
          <div className="results">
            {options.slice(0, 80).map(game => <button key={game.id} disabled={busy} onClick={() => play(game)}>
              <span className="mini"><Cover game={game}/></span>
              <span className="game-title">{game.title}</span>
              <span className="muted push">{game.platform}</span>
            </button>)}
            {!options.length && <p className="muted">No matching games.</p>}
          </div>
          {error && <p className="error">{error}</p>}
        </div>
      </Modal>}
    </section>
  )
}
