import { useState, type ReactNode } from 'react'
import { Clock3, Plus, Shuffle, ThumbsDown } from 'lucide-react'
import { PixelIcon } from './PixelIcon'
import { SceneDetails } from './SceneDetails'
import { scenes } from '../profile'
import type { CatalogGame, Game, GameTimes } from '../shared'
import { Cover, Modal, MoreButton, PlatformIcon } from './ui'
import { duration, gameEstimate, matchesTitle, timeLeft } from './games'
import { localDate } from './plan'
import { useRecommendations } from './Recommendations'
import './scene.css'

type Props = {
  games: Game[]
  times: Record<string, GameTimes>
  discover: boolean
  featured: CatalogGame[]
  upNext?: Game
  planned: boolean
  playingId?: string
  selectPlaying: (id: string) => void
  open: (game: Game | CatalogGame) => void
  start: (game: Game) => Promise<void>
  add: () => void
}

export function Landscape({url}: {url: string}) {
  const scene = scenes.find(item => item.url === url)
  return (
    <div className="landscape" data-scene-id={scene && 'focus' in scene ? scene.id : undefined} aria-hidden="true">
      <div className="scenery" style={{backgroundImage: url ? 'url("' + url + '")' : 'none'}}>
        {scene && <SceneDetails key={url} scene={scene.id}/>}
      </div>
    </div>
  )
}

function FeaturedCover({game, open}: {game: Game | CatalogGame, open: Props['open']}) {
  return <button className="case" onClick={() => open(game)} aria-label={'Open ' + game.title}>
    <span className="poster"><Cover game={game}/></span>
  </button>
}

function PlayingShelf({games, times, open, choose, playingId, selectPlaying}: Pick<Props, 'games' | 'times' | 'open' | 'playingId' | 'selectPlaying'> & {choose: ReactNode}) {
  const game = games.find(item => item.id === playingId) ?? games[0]
  const left = timeLeft(game, times[game.title])

  return <>
    <FeaturedCover game={game} key={game.id} open={open}/>
    <div className="spotlight-text">
      <div className="feature-label"><PixelIcon name="pad" size={22}/>Now playing</div>
      <h1 key={game.id} title={game.title} data-long={game.title.length > 32}>
        <button onClick={() => open(game)}>{game.title}</button>
      </h1>
      <p className="feature-meta">
        <span><PlatformIcon platform={game.platform}/>{game.platform}</span>
        {!!game.minutes && <span>{duration(game.minutes)} played</span>}
        {!!left && <span>~{duration(left > 90 ? Math.round(left / 60) * 60 : left)} left</span>}
      </p>
      <div className="playing-picks" role="group" aria-label="Choose a game in progress"
        onKeyDown={event => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
          const current = event.target
          if (!(current instanceof HTMLButtonElement)) return
          event.preventDefault()
          const next = event.key === 'ArrowRight' ? current.nextElementSibling : current.previousElementSibling
          if (next instanceof HTMLButtonElement && next.hasAttribute('aria-pressed')) {
            next.focus()
            next.click()
          }
        }}>
        {games.length > 1 && games.map(item =>
          <button key={item.id} className="mini" aria-pressed={game === item} title={item.title + ' on ' + item.platform}
            aria-label={'Show ' + item.title + ' on ' + item.platform}
            onClick={() => selectPlaying(item.id)}>
            <Cover game={item}/>
          </button>
        )}
        {choose}
      </div>
    </div>
  </>
}

export function NowPlaying({games, times, discover, featured, upNext, planned, playingId, selectPlaying, open, start, add}: Props) {
  const {dismiss} = useRecommendations()
  const [query, setQuery] = useState<string>()
  const [shown, setShown] = useState(80)
  const [cursor, setCursor] = useState(() => Date.parse(localDate()) / 86_400_000)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const playing = games.filter(game => game.status === 'Playing').sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
  const showPlaying = !discover && playing.length > 0
  const active = discover ? featured[cursor % (featured.length || 1)] : upNext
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

  async function hidePick(game: CatalogGame) {
    setBusy(true)
    setError('')
    try {
      await dismiss(game)
    } catch {
      setError('Could not hide this game. Try again.')
    } finally { setBusy(false) }
  }

  const choose = playing.length < games.length ?
    <button className="choose" title="Choose game" aria-label="Choose game" onClick={() => {setQuery('');setError('');setShown(80)}}><Plus size={15}/><span>Choose<span> game</span></span></button>
    : <button className="btn" onClick={add}><Plus size={15}/>Add game</button>

  return (
    <section className={showPlaying ? 'spotlight playing' : 'spotlight'} aria-label={discover ? 'Featured games' : 'Now playing'}>
      {showPlaying ? <PlayingShelf games={playing} open={open} times={times} choose={choose} playingId={playingId} selectPlaying={selectPlaying}/> : <>
        {active && <FeaturedCover game={active} key={activeKey} open={open}/>}
        <div className="spotlight-text">
          <div className="feature-label"><PixelIcon name={discover ? 'star' : 'pad'}/>{discover ? "Tonight’s pick" : planned ? 'Up next in your plan' : active ? 'Up next' : 'Now playing'}</div>
          <h1 key={activeKey} title={active?.title} data-long={active && active.title.length > 32} aria-live="polite">
            {active ? <button onClick={() => open(active)}>{active.title}</button> :
              discover ? 'Find another game' : games.length ? 'Nothing in progress' : 'Start your collection'}
          </h1>
          {active && <p className="feature-meta" key={'meta-' + activeKey}>
            {'platform' in active ? <span><PlatformIcon platform={active.platform}/>{active.platform}</span> : <span>{active.genre}</span>}
            {'minutes' in active && active.minutes > 0 && <span><Clock3 size={14}/>{duration(active.minutes)} played</span>}
            {story && <span><Clock3 size={14}/>{duration(story)} main story</span>}
          </p>}
          <div className="feature-actions">
            {active && <button className="btn primary" disabled={busy} onClick={() => 'id' in active ? play(active) : open(active)}>
              <PixelIcon name="cursor"/>{discover ? 'Game details' : 'Start playing'}
            </button>}
            {discover ? <>
              {!active && <button className="btn primary" onClick={add}><Plus size={15}/>Add game</button>}
              {featured.length > 1 && <button className="icon-btn" disabled={busy} title="Another pick" aria-label="Another pick"
                onClick={() => {
                  setError('')
                  setCursor(cursor + 1 + Math.floor(Math.random() * (featured.length - 1)))
                }}>
                <Shuffle size={19}/>
              </button>}
              {active && !('id' in active) && <button className="icon-btn" disabled={busy} title="Not interested"
                aria-label={'Not interested in ' + active.title} onClick={() => hidePick(active)}>
                <ThumbsDown size={19}/>
              </button>}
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
            {options.length > shown && <MoreButton onClick={() => setShown(shown + 80)}/>}
            {!options.length && <p className="muted">No matching games.</p>}
          </div>
          {error && <p className="error">{error}</p>}
        </div>
      </Modal>}
    </section>
  )
}
