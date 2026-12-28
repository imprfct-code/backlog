import { useEffect, useState } from 'react'
import { ArrowRight, Clock3, Plus, Star } from 'lucide-react'
import { catalog, catalogId } from '../catalog'
import type { CatalogGame, FeedReview, Game, GameTimes } from '../shared'
import { api } from './api'
import { duration, gameEstimate } from './games'
import { Cover } from './ui'
import './feed.css'

type Props = {
  guest: boolean
  games: Game[]
  times: Record<string, GameTimes>
  hidden: number[]
  edit: (game: Game) => void
  openLibrary: () => void
  add: (game: CatalogGame) => void
}

function pick(title: string, focus: number, text: string) {
  const game = catalog.find(game => game.title === title)!
  return { game, focus, text }
}

const picks = [
  pick('Outer Wilds', 69, 'Tune your signalscope to the banjo. Follow the music and see where you land.'),
  pick('Celeste', 52, 'Skip the strawberries on your first climb. Come back for them once you’ve nailed the dash.'),
  pick('Disco Elysium', 8, 'Let an awkward conversation go badly. Your detective gets some of his best lines that way.'),
  pick('Stray', 19, 'Take the rooftops. Look for open windows, warm blankets and things to knock over.'),
  pick('Hades', 6, 'Take the weapon that glows purple. You’ll earn extra Darkness and might find a new favorite.'),
  pick('Subnautica', 39, 'Give your first base a window. Watch the reef wake up while the sun rises.'),
]

const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium' })

export function Review({ review, byline = true }: { review: FeedReview, byline?: boolean }) {
  return (
    <article className="feed-review">
      <span className="poster"><Cover game={review}/></span>
      <div>
        <h3 dir="auto">{review.title}</h3>
        <div className="row feed-byline">
          <span className="feed-stars" role="img" aria-label={review.rating + ' out of 5 stars'}>
            {[1, 2, 3, 4, 5].map(n => <Star key={n} size={14} fill={n <= review.rating ? 'currentColor' : 'none'}/>)}
          </span>
          {byline && <a className="link" dir="auto" href={'/profile/' + review.username}>{review.author}</a>}
          <span>{review.platform}</span>
          <time dateTime={new Date(review.updatedAt).toISOString()}>{date.format(review.updatedAt)}</time>
        </div>
      </div>
      <p dir="auto">{review.text}</p>
    </article>
  )
}

function Community({ guest, openLibrary, hidden }: Pick<Props, 'guest' | 'openLibrary' | 'hidden'>) {
  const [reviews, setReviews] = useState<FeedReview[]>()
  const [failed, setFailed] = useState(false)
  const [visible, setVisible] = useState(3)

  async function load() {
    setFailed(false)
    try {
      const result = await api<{ reviews: FeedReview[] }>('/api/feed')
      setReviews(result.reviews)
    } catch {
      setFailed(true)
    }
  }

  useEffect(() => { void load() }, [])

  if (failed) return <p className="muted" role="alert">
    Couldn’t load community reviews. <button className="link" onClick={load}>Try again</button>
  </p>
  if (!reviews) return null
  if (!reviews.length) return guest ? null : (
    <p className="muted">Open a game in <button className="link" onClick={openLibrary}>your library</button> to share the first public review.</p>
  )
  const included = reviews.filter(review => !hidden.includes(catalogId(review) ?? 0))
  if (!included.length) return null
  return (
    <section>
      <h2>Community reviews</h2>
      {included.slice(0, visible).map((review, index) =>
        <Review key={index} review={review}/>
      )}
      {visible < included.length && <button className="link" onClick={() => setVisible(visible + 5)}>More reviews</button>}
    </section>
  )
}

export function Feed({ guest, openLibrary, add, games, hidden, edit, times }: Props) {
  const owned = new Map(games.map(game => [catalogId(game), game]))
  const included = (game: CatalogGame) => owned.has(game.appId) || !hidden.includes(game.appId)
  const recommendations = picks.filter(({ game }) => included(game))
  function length(game: CatalogGame) {
    return gameEstimate(owned.get(game.appId) ?? game, times[game.title])?.minutes ?? game.hours * 60
  }
  const shortGames = catalog.filter(game => included(game) && length(game) < 300)
    .sort((a, b) => length(a) - length(b))
  function action(game: CatalogGame) {
    return owned.has(game.appId) ? 'Open ' + game.title : 'Add ' + game.title + ' to library'
  }
  function open(game: CatalogGame) {
    const existing = owned.get(game.appId)
    if (existing) edit(existing)
    else add(game)
  }
  return (
    <div className="feed">
      <div className="feed-stream">
        <Community guest={guest} openLibrary={openLibrary} hidden={hidden}/>
        {recommendations.length > 0 && <section>
          <h2>Backlog picks</h2>
          <div className="feed-picks">
            {recommendations.map(({ game, focus, text }) => (
              <article className="feed-pick" key={game.appId}>
                <div className="feed-art">
                  <img src={game.cover} style={{ objectPosition: 'center ' + focus + '%' }} alt="" loading="lazy"/>
                </div>
                <h3>
                  <button className="row" onClick={() => open(game)} aria-label={action(game)}>
                    {game.title}
                    {owned.has(game.appId) ? <ArrowRight size={17}/> : <Plus size={17}/>}
                  </button>
                </h3>
                <div className="row feed-byline">
                  {game.genre}
                  <span className="time"><Clock3 size={13}/> {duration(length(game))}</span>
                </div>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>}
      </div>
      {shortGames.length > 0 && <aside className="feed-short">
        <h2>Under five hours</h2>
        {shortGames.map(game => (
          <button key={game.appId} onClick={() => open(game)} aria-label={action(game)}>
            <span className="mini"><Cover game={game}/></span>
            <span>
              {game.title}
              <span className="muted">
                {game.genre}<span className="feed-length"><Clock3 size={12}/>{duration(length(game))}</span>
              </span>
            </span>
            {owned.has(game.appId) ? <ArrowRight size={16}/> : <Plus size={16}/>}
          </button>
        ))}
      </aside>}
    </div>
  )
}
