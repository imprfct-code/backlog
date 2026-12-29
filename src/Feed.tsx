import { Skeleton } from './Skeleton'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Clock3, Star } from 'lucide-react'
import { catalog, catalogId } from '../catalog'
import type { CatalogGame, FeedReview, Game, GameTimes, ReviewComment } from '../shared'
import { api } from './api'
import { duration, gameEstimate } from './games'
import { GameLink } from './GameInfo'
import { ReviewActions } from './ReviewActions'
import { ArtworkImage, Cover } from './ui'
import './feed.css'

type Props = {
  guest: boolean
  games: Game[]
  times: Record<string, GameTimes>
  hidden: number[]
  openLibrary: () => void
  open: (game: CatalogGame) => void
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

export function Review({ review, byline = true, comments }: { review: FeedReview, byline?: boolean, comments?: ReviewComment[] }) {
  const text = useRef<HTMLParagraphElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [clipped, setClipped] = useState(false)

  useEffect(() => {
    const paragraph = text.current!
    const observer = new ResizeObserver(() => setClipped(paragraph.scrollHeight > paragraph.clientHeight + 1))
    observer.observe(paragraph)
    return () => observer.disconnect()
  }, [review.text])

  return (
    <article className="feed-review">
      <GameLink className="poster" game={review}><Cover game={review}/></GameLink>
      <div>
        <h3 dir="auto"><GameLink game={review}>{review.title}</GameLink></h3>
        <div className="row feed-byline">
          <span className="feed-stars" role="img" aria-label={review.rating + ' out of 5 stars'}>
            {[1, 2, 3, 4, 5].map(n => <Star key={n} size={14} fill={n <= review.rating ? 'currentColor' : 'none'}/>)}
          </span>
          {byline && <a className="link" dir="auto" href={'/profile/' + review.username}>{review.author}</a>}
          <span>{review.platform}</span>
          <time dateTime={new Date(review.updatedAt).toISOString()}>{date.format(review.updatedAt)}</time>
        </div>
      </div>
      <p ref={text} dir="auto" data-expanded={expanded}>{review.text}</p>
      {(clipped || expanded) && <button className="link review-toggle" aria-expanded={expanded}
        onClick={() => {
          if (expanded) text.current?.scrollIntoView({block: 'start'})
          setExpanded(!expanded)
        }}>{expanded ? 'Show less' : 'Read more'}</button>}
      <ReviewActions review={review} initial={comments}/>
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
  if (!reviews) return <Skeleton view="Discover"/>
  if (!reviews.length) return guest ? null : (
    <p className="muted">Open a game in <button className="link" onClick={openLibrary}>your library</button> to share the first public review.</p>
  )
  const included = reviews.filter(review => !hidden.includes(catalogId(review) ?? 0))
  if (!included.length) return null
  return (
    <section>
      <h2>Community reviews</h2>
      {included.slice(0, visible).map(review =>
        <Review key={review.id} review={review}/>
      )}
      {visible < included.length && <button className="link" onClick={() => setVisible(visible + 5)}>More reviews</button>}
    </section>
  )
}

export default function Feed({ guest, openLibrary, open, games, hidden, times }: Props) {
  const owned = new Map(games.map(game => [catalogId(game), game]))
  const included = (game: CatalogGame) => owned.has(game.appId) || !hidden.includes(game.appId)
  const recommendations = picks.filter(({ game }) => included(game))
  function length(game: CatalogGame) {
    return gameEstimate(owned.get(game.appId) ?? game, times[game.title])?.minutes ?? game.hours * 60
  }
  const shortGames = catalog.filter(game => included(game) && length(game) < 300)
    .sort((a, b) => length(a) - length(b))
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
                  <ArtworkImage src={game.cover} style={{ objectPosition: 'center ' + focus + '%' }} alt="" loading="lazy"/>
                </div>
                <h3>
                  <button className="row" onClick={() => open(game)} aria-label={'Open ' + game.title}>
                    {game.title}
                    <ArrowRight size={17}/>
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
          <button key={game.appId} onClick={() => open(game)} aria-label={'Open ' + game.title}>
            <span className="mini"><Cover game={game}/></span>
            <span>
              {game.title}
              <span className="muted">
                {game.genre}<span className="feed-length"><Clock3 size={12}/>{duration(length(game))}</span>
              </span>
            </span>
            <ArrowRight size={16}/>
          </button>
        ))}
      </aside>}
    </div>
  )
}
