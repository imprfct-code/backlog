import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import * as motion from 'motion/react-m'
import { Clock3, Plus, Shuffle, ThumbsDown } from 'lucide-react'
import { PixelIcon } from './PixelIcon'
import type { CatalogGame, Game, GameTimes } from '../shared'
import { Cover, Modal, MoreButton, PlatformIcon } from './ui'
import { duration, gameEstimate, matchesTitle, timeLeft } from './games'
import { localDate } from './plan'
import { useRecommendations } from './Recommendations'

type Props = {
  games: Game[]
  times: Record<string, GameTimes>
  discover: boolean
  featured: CatalogGame[]
  upNext?: Game
  planned: boolean
  playingId?: string
  selectPlaying: (id: string) => void
  playingOrder: string[]
  reorderPlaying: (ids: string[]) => void
  open: (game: Game | CatalogGame) => void
  start: (game: Game) => Promise<void>
  add: () => void
}

function FeaturedCover({game, open}: {game: Game | CatalogGame, open: Props['open']}) {
  return <button className="case" onClick={() => open(game)} aria-label={'Open ' + game.title}>
    <span className="poster"><Cover game={game}/></span>
  </button>
}

type ShelfProps = Pick<Props, 'games' | 'times' | 'open' | 'playingId' | 'selectPlaying' | 'reorderPlaying'> & {choose: ReactNode}

function allowShelfSwipe(event: PointerEvent<HTMLDivElement>) {
  if (event.pointerType !== 'touch' || !event.isPrimary) return
  const shelf: HTMLDivElement = event.currentTarget
  const delay = shelf.scrollWidth > shelf.clientWidth ? 180 : 0
  const listeners = new AbortController()
  const {signal} = listeners
  shelf.addEventListener('touchmove', move => {
    const touch = move.touches[0]
    const vertical = Math.abs(touch.clientY - event.clientY) > Math.abs(touch.clientX - event.clientX)
    if (move.timeStamp - event.timeStamp < delay || vertical) listeners.abort()
    else if (move.cancelable) move.preventDefault()
  }, {passive: false, signal})
  shelf.addEventListener('touchend', () => listeners.abort(), {signal})
  shelf.addEventListener('touchcancel', () => listeners.abort(), {signal})
}

function PlayingShelf({games, times, open, choose, playingId, selectPlaying, reorderPlaying}: ShelfProps) {
  const [preview, setPreview] = useState<Game[]>()
  const row = useRef<HTMLDivElement>(null)
  const picks = preview ?? games
  const game = games.find(item => item.id === playingId) ?? games[0]
  const left = timeLeft(game, times[game.title])

  function finish(next = preview) {
    setPreview(undefined)
    if (!next || next.every((item, index) => item.id === games[index]?.id)) return
    selectPlaying(game.id)
    reorderPlaying(next.map(item => item.id))
  }

  function drop(id: string, offset: number) {
    const group = row.current
    const from = games.findIndex(item => item.id === id)
    if (!group || from < 0) return setPreview(undefined)
    // A fast drag can cross several covers between animation frames.
    const [first, second] = group.querySelectorAll('button')
    const step = second.offsetLeft - first.offsetLeft
    const to = Math.max(0, from + Math.round(offset / step))
    const next = [...games]
    next.splice(from, 1)
    next.splice(to, 0, games[from])
    finish(next)
  }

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
      <motion.div className="playing-picks" layoutScroll onPointerDown={allowShelfSwipe}>
        {games.length > 1 && <motion.Reorder.Group as="div" ref={row} axis="x" values={picks} onReorder={setPreview}
          role="group" aria-label="Choose a game in progress" onBlur={() => finish()}
          onKeyDown={event => {
            if (event.key === 'Escape') setPreview(undefined)
            if (event.key === ' ' && !event.repeat) finish()
            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
            const focused = event.currentTarget.querySelector<HTMLButtonElement>('button:focus')
            if (focused !== event.target) focused?.click()
          }}>
          {picks.map(item => <motion.Reorder.Item as="button" key={item.id} value={item} className="mini"
            aria-pressed={game.id === item.id} aria-label={'Show ' + item.title + ' on ' + item.platform}
            title={item.title + ' on ' + item.platform + ' · Drag to reorder'}
            aria-description="Press Space, move with the arrow keys, then press Space to drop or Escape to cancel."
            whileDrag={{scale: 1.06, opacity: 1}} dragMomentum={false}
            onDragEnd={(event, {offset}) => event.type === 'pointercancel' ? setPreview(undefined) : drop(item.id, offset.x)}
            onClick={() => selectPlaying(item.id)}>
            <Cover game={item}/>
          </motion.Reorder.Item>)}
        </motion.Reorder.Group>}
        {choose}
      </motion.div>
    </div>
  </>
}

export default function NowPlaying({
  games, times, discover, featured, upNext, planned, playingId, selectPlaying, playingOrder, reorderPlaying, open, start, add,
}: Props) {
  const {dismiss} = useRecommendations()
  const [query, setQuery] = useState<string>()
  const [shown, setShown] = useState(80)
  const [cursor, setCursor] = useState(() => Date.parse(localDate()) / 86_400_000)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const rank = new Map(playingOrder.map((id, index) => [id, index]))
  const playing = games.filter(game => game.status === 'Playing').sort((a, b) =>
    (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size) || (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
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
      {showPlaying ? <PlayingShelf games={playing} open={open} times={times} choose={choose}
        playingId={playingId} selectPlaying={selectPlaying} reorderPlaying={reorderPlaying}/> : <>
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
