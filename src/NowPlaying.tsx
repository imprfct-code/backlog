import * as motion from 'motion/react-m'
import { useState } from 'react'
import { Clock3, Play, Plus, Shuffle } from 'lucide-react'
import { SceneDetails } from './SceneDetails'
import type { CatalogGame, Game, GameTimes } from '../shared'
import { Cover, Modal, PlatformIcon, tiltCover } from './ui'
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

export function Landscape({url, isDusk}: {url: string, isDusk: boolean}) {
  return (
    <div className="landscape" aria-hidden="true">
      <div className="scenery" style={{backgroundImage: url ? 'url("' + url + '")' : 'none'}}>
        <SceneDetails key={url} url={url} isDusk={isDusk}/>
      </div>
    </div>
  )
}

export function NowPlaying({games, times, discover, featured, open, start, add, demo}: Props) {
  const [query, setQuery] = useState<string>()
  const [cursor, setCursor] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const playing = games.filter(game => game.status === 'Playing').sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
  const showPlaying = !discover && playing.length > 0
  const active = discover ? featured[cursor % (featured.length || 1)] : games.find(game => game.status === 'Backlog')
  const activeKey = active && ('id' in active ? active.id : active.appId)
  const story = active && times[active.title]?.main
  const options = query === undefined ? [] : games.filter(game =>
    game.status !== 'Playing' && game.title.toLowerCase().includes(query.trim().toLowerCase()))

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
    <button className="choose" onClick={() => {setQuery('');setError('')}}><Plus size={14}/>Choose game</button>
    : <button className="btn" onClick={add}><Plus size={15}/>Add game</button>

  return (
    <section className={showPlaying ? 'spotlight playing' : 'spotlight'} aria-label={discover ? 'Featured games' : 'Now playing'}>
      {showPlaying ? <>
        <div className="playing-heading"><h1>Now playing</h1>{choose}</div>
        <div className="playing-games">
          {playing.map(game => <motion.button layout="position" className="playing-game" key={game.id} title={game.title}
            aria-label={`Open ${game.title}, ${game.platform}, ${duration(game.minutes)} played`} onClick={() => open(game)}>
            <span className="case poster" onPointerMove={tiltCover}><Cover game={game}/></span>
            <span className="playing-title">{game.title}</span>
            <span className="feature-meta">
              <span><PlatformIcon platform={game.platform}/><span className="platform-name">{game.platform}</span></span>
              <span><Clock3 size={14}/>{duration(game.minutes)}</span>
            </span>
          </motion.button>)}
        </div>
      </> : <>
        {active && <button className="case poster" key={activeKey} onPointerMove={tiltCover}
          onClick={() => open(active)} aria-label={'Open ' + active.title}>
          <Cover game={active}/>
        </button>}
        <div className="spotlight-text">
          <div className="feature-label">{discover ? "Tonight’s pick" : active ? 'Up next' : 'Now playing'}</div>
          <h1 key={activeKey} title={active?.title}>{active?.title ?? (games.length ? 'Nothing in progress' : 'Start your collection')}</h1>
          {active && <p className="feature-meta" key={'meta-' + activeKey}>
            {'platform' in active ? <span><PlatformIcon platform={active.platform}/>{active.platform}</span> : <span>{active.genre}</span>}
            {'minutes' in active && active.minutes > 0 && <span><Clock3 size={14}/>{duration(active.minutes)} played</span>}
            {story && <span>{duration(story)} main story</span>}
          </p>}
          <div className="feature-actions">
            {active && <button className="btn primary" disabled={busy} onClick={() => 'id' in active ? play(active) : open(active)}>
              <Play size={14}/>{discover ? 'Game details' : 'Start playing'}
            </button>}
            {discover ? <>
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
