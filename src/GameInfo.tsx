import { Skeleton } from './Skeleton'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react'
import { createPortal } from 'react-dom'
import { catalogId, coverSource } from '../catalog'
import type { GameInfo as Details, GameTimes, Status } from '../shared'
import { api } from './api'
import { duration, gameEstimate } from './games'
import { useRecommendations } from './Recommendations'
import { ArtworkImage, Cover, CoverPlaceholder, Modal } from './ui'
import './game-info.css'

type Title = {
  title: string
  cover: string
  platform?: string | null
  appId?: number
  externalId?: string
  genre?: string
  release?: string
  hours?: number | null
}

export function GameLink({game, children, className, storeLinks, actions}: {
  game: Title, children: ReactNode, className?: string, storeLinks?: ReactNode, actions?: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return <>
    <button type="button" className={className} aria-label={'About ' + game.title} aria-haspopup="dialog"
      onClick={() => setOpen(true)}>{children}</button>
    {open && createPortal(<Modal close={close}>
      <GameInfo game={game} storeLinks={storeLinks}>{actions?.(close)}</GameInfo>
    </Modal>, document.body)}
  </>
}

function Gallery({info, game}: {info: Details, game: Title}) {
  const startX = useRef(0)
  const [index, setIndex] = useState(0)
  const [failed, setFailed] = useState<string[]>([])
  const [slow, setSlow] = useState(false)
  const available = (info.screenshots).filter(image => !failed.includes(image))
  if (!available.length) return <div className="game-backdrop" aria-hidden="true"/>
  const current = index % available.length
  const original = available[current]
  const preview = info.previews?.[original]
  const src = slow && preview ? preview : original
  function failedImage(timedOut: boolean) {
    if (!slow && preview && preview !== original) setSlow(true)
    else if (timedOut) setFailed(info.screenshots)
    else setFailed([...failed, original])
  }
  function move(step: number) {
    setIndex((current + step + available.length) % available.length)
  }
  return <div className="game-gallery" onPointerDown={event => {
    if (event.pointerType === 'mouse' || !event.isPrimary || available.length < 2) return
    if (event.target instanceof Element && event.target.closest('button')) return
    startX.current = event.clientX
    event.currentTarget.setPointerCapture(event.pointerId)
  }} onPointerUp={event => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const distance = event.clientX - startX.current
    if (Math.abs(distance) > 40) move(distance < 0 ? 1 : -1)
  }} onKeyDown={event => {
    if (event.key === 'ArrowLeft') move(-1)
    if (event.key === 'ArrowRight') move(1)
  }}>
    <ArtworkImage src={src} alt={game.title + ' screenshot ' + (current + 1)} fetchPriority="high"
      onError={() => failedImage(false)} onTimeout={() => failedImage(true)}/>
    {available.length > 1 && <>
      <button className="gallery-prev" aria-label="Previous screenshot" onClick={() => move(-1)}><ChevronLeft/></button>
      <button className="gallery-next" aria-label="Next screenshot" onClick={() => move(1)}><ChevronRight/></button>
      <span>{current + 1} / {available.length}</span>
    </>}
  </div>
}

function gameInfoPath(game: Title) {
  const store = game.platform === 'PSN' ? 'PSN' : 'Steam'
  const steamId = catalogId(game)
  const query = new URLSearchParams({title: game.title, store})
  if (steamId && /^[1-9]\d{0,9}$/.test(String(steamId))) query.set('steamId', String(steamId))
  return '/api/game-info?' + query
}

export function StoreCover({game, onFound}: {
  game: Title
  onFound?: (cover: string) => void
}) {
  const [cover, setCover] = useState('')
  if (coverSource(game) || cover) return <Cover game={{title: game.title, cover: game.cover || cover}}/>
  return <CoverPlaceholder title={game.title} find={() => {
    api<Details>(gameInfoPath(game)).then(info => {
      if (!info.cover) return
      setCover(info.cover)
      onFound?.(info.cover)
    }).catch(() => {})
  }}/>
}

function PlayTimes({main, extra, complete}: {main?: number, extra?: number | null, complete?: number | null}) {
  if (!main && !extra && !complete) return null
  return <dl className="info-length">
    {!!main && <div>
      <dt>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path fill="#91a6d7" d="M5 9 13 1h2v3L7 12z"/>
          <path fill="#e1f3ff" d="M5 9 13 1h2L6 10z"/>
          <path fill="#c87b61" d="M1 13h1v-1h1v-1h1v-1h2v2H5v1H4v1H3v1H1z"/>
          <path fill="#ffd17d" d="M2 7h2v1h1v1h1v1h1v1h1v1h1v2H7v-1H6v-1H5v-1H4v-1H3V9H2zM1 13h2v2H1z"/>
        </svg>
        Main story
      </dt>
      <dd>{duration(main)}</dd>
    </div>}
    {!!extra && <div>
      <dt>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path fill="#9f4953" d="M2 3h12v1h1v10H1V4h1z"/>
          <path fill="#e98655" d="M2 4h12v3H2zm0 5h12v3H2z"/>
          <path fill="#ffd279" d="M2 3h12v1H2zM1 4h2v9H1zm12 0h2v9h-2zM1 13h14v1H1z"/>
          <path fill="#492345" d="M3 7h10v2H3z"/>
          <path fill="#fff2ac" d="M6 6h4v4H6z"/>
          <path fill="#8c4453" d="M7 7h2v2H7z"/>
        </svg>
        With extras
      </dt>
      <dd>{duration(extra)}</dd>
    </div>}
    {!!complete && <div>
      <dt>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path fill="#da8845" fillRule="evenodd" d="M0 3h16v4h-1v1h-1v1h-3v1h-1v1H9v2h2v1h1v1H4v-1h1v-1h2v-2H6v-1H5V9H2V8H1V7H0zm2 1v2h1v1h1V4zm10 0v3h1V6h1V4z"/>
          <path fill="#ffcc60" d="M4 2h8v6h-1v1H5V8H4zM7 9h2v3H7zM5 13h6v1H5z"/>
          <path fill="#fff4b1" d="M3 1h10v2H3zm2 2h2v4H5zm2 4h1v1H7z"/>
        </svg>
        Completionist
      </dt>
      <dd>{duration(complete)}</dd>
    </div>}
  </dl>
}

export function GameInfo({game, status, progress, times, children, notes, storeLinks}: {
  game: Title, status?: Status, progress?: ReactNode, times?: GameTimes, children?: ReactNode, notes?: ReactNode, storeLinks?: ReactNode
}) {
  const [info, setInfo] = useState<Details>()
  const [attempt, setAttempt] = useState(0)
  const {match} = useRecommendations()
  const store = game.platform === 'PSN' ? 'PSN' : 'Steam'
  const url = gameInfoPath(game)
  useEffect(() => {
    let active = true
    setInfo(undefined)
    api<Details>(url).then(data => { if (active) setInfo(data) })
      .catch(() => { if (active) setInfo({screenshots: []}) })
    return () => { active = false }
  }, [url, attempt])
  const compact = !!game.release && !game.hours && !status
  if (!info) return <Skeleton view="game" compact={compact}/>
  const length = info.times ?? times
  const main = gameEstimate({...game, hours: game.hours ?? null}, length)?.minutes
  const release = info.release ?? game.release
  const genre = (game.genre || info.genre)?.replaceAll(' · ', ', ')
  const recommendation = match({...game, genre, tags: info.tags, stats: info.stats})
  const artwork = {title: game.title, cover: coverSource(game) || info.cover || ''}
  const fallback = store === 'PSN' ? 'https://store.playstation.com/en-us/search/' + encodeURIComponent(game.title)
    : 'https://store.steampowered.com/search/?term=' + encodeURIComponent(game.title)
  return <article className="game-info" data-compact={compact}>
    <Gallery key={url + attempt} info={info} game={artwork}/>
    <div className="info-content">
      <header>
        <span className="info-cover"><span className="poster"><Cover game={artwork}/></span></span>
        <div>
          {status && <div className="row info-progress">
            <span className="info-status">{status}</span>{progress}
          </div>}
          <h2 id="dialog-title" dir="auto">{game.title}</h2>
          <p className="meta">{game.platform && <span>{game.platform}</span>}{genre && <span>{genre}</span>}{release && <span>{release}</span>}</p>
        </div>
      </header>
      {children}
      <PlayTimes main={main} extra={length?.extra} complete={length?.complete}/>
      {storeLinks}
      {recommendation && <p className="info-notes"><b>Why this fits</b>{recommendation.reason}</p>}
      {info.description ? <p className="game-description" dir="auto">{info.description}</p> :
        <p className="muted">No store description available. <button className="link" onClick={() => setAttempt(attempt + 1)}>Try again</button></p>}
      <footer>
        {info.developer && <p>Developer <b>{info.developer}</b></p>}
        {info.publisher && info.publisher !== info.developer && <p>Publisher <b>{info.publisher}</b></p>}
        {!storeLinks && <a className="link" target="_blank" rel="noreferrer" href={info.store || fallback}>
          {info.store ? info.store.includes('playstation.com') ? 'PlayStation Store' : 'Steam' : 'Search store'} <ExternalLink size={14}/>
        </a>}
      </footer>
      {notes}
    </div>
  </article>
}
