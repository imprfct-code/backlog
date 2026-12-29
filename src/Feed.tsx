import { Skeleton } from './Skeleton'
import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowRight, BookmarkPlus, Clock3, EyeOff, ListOrdered, SlidersHorizontal, Star, ThumbsDown } from 'lucide-react'
import { catalog, catalogId, steamCover } from '../catalog'
import type { CatalogGame, FeedReview, GameTimes, ReviewComment } from '../shared'
import { asWish, dismissalPeriod, releaseDate, type Wish } from '../wishlist'
import type { PickFilter, PickMode } from './taste'
import { api } from './api'
import { duration, gameEstimate } from './games'
import { GameLink } from './GameInfo'
import { ActionMenu } from './ActionMenu'
import { Dropdown } from './Dropdown'
import { useRecommendations } from './Recommendations'
import { ReviewActions } from './ReviewActions'
import { ArtworkImage, Cover, Modal, MoreButton } from './ui'
import './feed.css'
import './hidden-games.css'

type Props = {
  onFocus: (title: string) => void
  onFilter: (filter: PickFilter) => void
  saveWish: (game: Wish) => Promise<void>
  times: Record<string, GameTimes>
  hidden: number[]
  openTiers: () => void
  open: (game: CatalogGame) => void
}

function pick(title: string, focus: number) {
  const game = catalog.find(game => game.title === title)!
  return {game, focus}
}

const editorial = [
  pick('Outer Wilds', 69),
  pick('Celeste', 52),
  pick('Disco Elysium', 8),
  pick('Stray', 19),
  pick('Hades', 6),
  pick('Subnautica', 39),
]

const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium' })

function PickArt({game, focus}: {game: Wish, focus?: number}) {
  const [failed, setFailed] = useState(false)
  if (failed || (!game.appId && !game.cover)) return <Cover game={game}/>
  const src = focus === undefined && game.appId ? steamCover(game.appId, 'header.jpg') : game.cover
  return <ArtworkImage src={src} style={{objectPosition: 'center ' + (focus ?? 50) + '%'}} alt="" loading="lazy"
    onError={() => setFailed(true)}/>
}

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

function Community({hidden}: Pick<Props, 'hidden'>) {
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
  if (!reviews) return <Skeleton view="rows"/>
  const included = reviews.filter(review => !hidden.includes(catalogId(review) ?? 0))
  if (!included.length) return null
  return (
    <section>
      <h2>Community reviews</h2>
      {included.slice(0, visible).map(review =>
        <Review key={review.id} review={review}/>
      )}
      {visible < included.length && <MoreButton items="reviews" onClick={() => setVisible(visible + 5)}/>}
    </section>
  )
}

const modes: Record<PickMode, string> = {
  all: 'All picks', main: 'Main game', side: 'Side game', gems: 'Hidden gems',
}

function PickFilters({onFilter}: Pick<Props, 'onFilter'>) {
  const {mode, playing, anchor} = useRecommendations()
  const choices = anchor ? [anchor, ...playing.filter(game => game.title !== anchor.title)] : playing
  return <div className="pick-filters">
    <div className="row pick-tabs" role="group" aria-label="Recommendation type">
      {Object.entries(modes).map(([key, label]) => (
        <button key={key} aria-pressed={key === mode} onClick={() => onFilter({mode: key as PickMode})}>{label}</button>
      ))}
    </div>
    {mode === 'side' && choices.length > 0 && <div className="row pair-controls">
      <span>Pair with</span>
      <Dropdown label="Pair with" className="pick-source" value={anchor?.title ?? ''}
        options={[{value: '', label: 'No pairing'}, ...choices.map(game => ({value: game.title, label: game.title}))]}
        onChange={value => onFilter({mode, anchor: choices.find(game => game.title === value) ?? null})}/>
    </div>}
    {mode === 'gems' && <p className="muted">Steam 90%+ positive, under 20,000 reviews</p>}
  </div>
}

type Card = {game: CatalogGame | Wish, focus?: number, text?: string}

export default function Feed({ openTiers, open, onFocus, onFilter, saveWish, hidden, times }: Props) {
  const {picks, savedPicks, watch, mode, fit, match, ranked, dismissed, reduced, lowerPriority,
    known, dismiss, restore, sources, selected} = useRecommendations()
  const [visible, setVisible] = useState(6)
  const [previewCount, setPreviewCount] = useState(3)
  const [managing, setManaging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const feedback = [...dismissed, ...reduced]
  const personal = picks.length > 0 || savedPicks.length > 0 || !!selected || mode !== 'all'
  const cards: Card[] = picks.length || selected || mode !== 'all'
    ? picks.map(game => ({game, focus: editorial.find(pick => pick.game.appId === game.appId)?.focus, text: match(game)?.reason}))
    : editorial.filter(({game}) => !known(game))
  for (const [index, game] of savedPicks.slice(0, 30).entries()) {
    const slot = index * 6 + (lowerPriority(game) ? 5 : 2)
    cards.splice(slot, 0, {game, text: match(game)?.reason})
  }
  const recommendations = cards.slice(0, visible).map(card => ({
    ...card, minutes: gameEstimate({hours: null, ...card.game}, times[card.game.title])?.minutes,
  }))
  const shortGames = (personal ? picks : catalog).flatMap(game => {
    const minutes = gameEstimate(game, times[game.title])?.minutes
    return minutes && minutes < 300 && !known(game) && !recommendations.some(pick => pick.game.appId === game.appId)
      ? [{game, minutes}] : []
  }).sort((a, b) => a.minutes - b.minutes).slice(0, 6)
  function changeFilter(filter: PickFilter) {
    setVisible(6)
    setPreviewCount(3)
    onFilter(filter)
  }
  function pair(game: Wish) {
    onFocus('')
    changeFilter({mode: 'side', anchor: game})
    top.current?.scrollIntoView({block: 'start'})
    top.current?.focus({preventScroll: true})
  }
  async function update(action: Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action
    } catch {
      setError('Could not update your recommendations. Try again.')
    } finally {
      setBusy(false)
    }
  }
  function actions(game: Wish, upcoming = false) {
    return <ActionMenu label={'Actions for ' + game.title} disabled={busy} items={[
      (upcoming || 'hours' in game) && {
        label: 'Add to wishlist', icon: <BookmarkPlus size={16}/>,
        onClick: () => update(saveWish(asWish(game))),
      },
      !upcoming && mode !== 'side' && mode !== 'main' && {
        label: 'Find a side game', icon: <ArrowRight size={16}/>, onClick: () => pair(game),
      },
      {label: 'Not interested', icon: <ThumbsDown size={16}/>,
        ariaLabel: 'Not interested in ' + game.title, onClick: () => update(dismiss(game))},
    ]}/>
  }
  function closeDismissed() {
    setManaging(false)
    setError('')
  }
  return <>
    <div className="feed">
      <div className="feed-stream">
        <section>
          <div className="pick-heading row" ref={top} tabIndex={-1}>
            <h2>
              {sources.length ? <Dropdown className="source-title" label="Base recommendations on"
                options={[{value: '', label: 'All preferences'}, ...sources.map(title => ({value: title, label: 'Like ' + title}))]}
                value={selected} onChange={title => { setVisible(6); setPreviewCount(3); onFocus(title) }}>
                {selected ? <span className="chosen-source">Like {selected}</span> : 'For you'}
              </Dropdown> : personal ? 'For you' : 'Backlog picks'}
            </h2>
            {watch.length > 0 && <a className="watch-jump" href="#upcoming-picks">Upcoming<ArrowDown size={14}/></a>}
            <ActionMenu label="Recommendation settings" items={[
              {label: ranked.length ? 'Edit your tier list' : 'Rank games for better picks', icon: <ListOrdered size={16}/>, onClick: openTiers},
              {label: 'Dismissed games', hint: String(feedback.length), icon: <EyeOff size={16}/>,
                onClick: () => { setError(''); setManaging(true) }},
            ]}><SlidersHorizontal size={17}/></ActionMenu>
          </div>
          <PickFilters onFilter={changeFilter}/>
          {!managing && error && <p role="alert" className="error">{error}</p>}
          {!recommendations.length && <p className="muted" role="status">
            {selected ? 'No more matches for ' + selected + '. ' : 'No new picks right now. '}
            {(!!selected || mode !== 'all') && <button className="link"
              onClick={() => { onFocus(''); changeFilter({mode: 'all'}) }}>Show all picks</button>}
          </p>}
          <div className="feed-picks">
            {recommendations.map(({game, focus, text, minutes}) => (
              <article className="feed-pick" key={game.appId ?? game.title}>
                <div className="feed-art"><PickArt game={game} focus={focus}/></div>
                <div className="row pick-title">
                  <h3>
                    {'hours' in game
                      ? <button onClick={() => open(game)} aria-label={'Open ' + game.title}>{game.title}</button>
                      : <GameLink game={game}>{game.title}</GameLink>}
                  </h3>
                  {actions(game)}
                </div>
                <div className="row feed-byline">
                  {!('hours' in game) && <a href={'/wishlist#wish-' + encodeURIComponent(game.title)}>On your wishlist</a>}
                  {game.genre}
                  {minutes && <span className="time"><Clock3 size={13}/> {duration(minutes)}</span>}
                </div>
                {fit && <span className="pick-style">{fit(game)?.reason}</span>}
                {text && <p>{text}</p>}
                {mode === 'main' && <button className="link feed-pair" aria-label={'Find a side game for ' + game.title}
                  onClick={() => pair(game)}>Find a side game <ArrowRight size={15}/></button>}
              </article>
            ))}
          </div>
          {visible < Math.min(30, cards.length) && <MoreButton items="recommendations" onClick={() => setVisible(visible + 6)}/>}
        </section>
        <Community hidden={hidden}/>
      </div>
      {(shortGames.length > 0 || watch.length > 0) && <aside className="feed-extra">
        {watch.length > 0 && <section className="feed-upcoming" id="upcoming-picks" tabIndex={-1}>
          <h2>Worth watching</h2>
          {watch.slice(0, previewCount).map(game => (
            <article key={game.appId}>
              <span className="mini"><Cover game={game}/></span>
              <div>
                <h3><GameLink game={game}>{game.title}</GameLink></h3>
                <span className="muted meta"><span>{releaseDate(game.release)}</span><span>{game.genre}</span></span>
                {match(game) && <p>{match(game)?.reason}</p>}
              </div>
              {actions(game, true)}
            </article>
          ))}
          {watch.length > previewCount && <MoreButton items="upcoming games" onClick={() => setPreviewCount(previewCount + 3)}/>}
        </section>}
        {shortGames.length > 0 && <section className="feed-short">
          <h2>Under five hours</h2>
          {shortGames.map(({game, minutes}) => (
            <button key={game.appId} onClick={() => open(game)} aria-label={'Open ' + game.title}>
              <span className="mini"><Cover game={game}/></span>
              <span>
                {game.title}
                <span className="muted">
                  {game.genre}<span className="feed-length"><Clock3 size={12}/>{duration(minutes)}</span>
                </span>
              </span>
            </button>
          ))}
        </section>}
      </aside>}
    </div>
    {managing && <Modal close={closeDismissed}>
      <div className="stack hidden-games">
        <h2 id="dialog-title">Dismissed games</h2>
        <p className="muted" role="status">{feedback.length
          ? 'Hidden for 14 days, then lower priority for 14 days.' : 'No dismissed games.'}</p>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="hidden-list">
          {feedback.map(game => {
            const lower = lowerPriority(game)
            const until = game.dismissedAt + (lower ? 2 : 1) * dismissalPeriod
            return <div className="row" key={game.appId ?? game.title}>
              <span className="mini"><Cover game={game}/></span>
              <div className="hidden-title"><bdi>{game.title}</bdi>
                <span className="muted row">{lower ? 'Lower priority until ' : 'Hidden until '}{date.format(until)}</span>
              </div>
              <button className="link push" disabled={busy} aria-label={'Restore ' + game.title}
                onClick={() => update(restore(game))}>Restore</button>
            </div>
          })}
        </div>
      </div>
    </Modal>}
  </>
}
