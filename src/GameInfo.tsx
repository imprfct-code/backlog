import { Skeleton } from './Skeleton'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react'
import { createPortal } from 'react-dom'
import { catalogId, coverSource, watchDogs } from '../catalog'
import type { GameInfo as Details, GameTimes } from '../shared'
import { api } from './api'
import { duration, gameEstimate } from './games'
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

export function GameLink({game, children, className, storeLinks}: {
  game: Title, children: ReactNode, className?: string, storeLinks?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className={className} aria-label={'About ' + game.title} aria-haspopup="dialog"
      onClick={() => setOpen(true)}>{children}</button>
    {open && createPortal(<Modal close={() => setOpen(false)}><GameInfo game={game} storeLinks={storeLinks}/></Modal>, document.body)}
  </>
}

function Gallery({info, game}: {info?: Details, game: Title}) {
  const startX = useRef(0)
  const [index, setIndex] = useState(0)
  const [failed, setFailed] = useState<string[]>([])
  const [slow, setSlow] = useState(false)
  const available = (info?.screenshots ?? []).filter(image => !failed.includes(image))
  if (!available.length) return <div className="game-backdrop">
    {game.cover && <img src={game.cover} alt=""/>}
  </div>
  const current = index % available.length
  const original = available[current]
  const preview = info?.previews?.[original]
  const src = slow && preview ? preview : original
  function failedImage(timedOut: boolean) {
    if (!slow && preview && preview !== original) setSlow(true)
    else if (timedOut) setFailed(info?.screenshots ?? [])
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
  const steamId = (game.platform === 'Steam' && game.externalId) || game.appId ||
    game.cover.match(/\.steamstatic\.com\/.*?apps\/(\d+)\//)?.[1] ||
    (coverSource(game) === watchDogs.cover ? watchDogs.appId : catalogId(game))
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

export function GameInfo({game, times, children, notes, storeLinks}: {
  game: Title, times?: GameTimes, children?: ReactNode, notes?: ReactNode, storeLinks?: ReactNode
}) {
  const [info, setInfo] = useState<Details>()
  const [attempt, setAttempt] = useState(0)
  const store = game.platform === 'PSN' ? 'PSN' : 'Steam'
  const url = gameInfoPath(game)
  useEffect(() => {
    let active = true
    setInfo(undefined)
    api<Details>(url).then(data => { if (active) setInfo(data) })
      .catch(() => { if (active) setInfo({screenshots: []}) })
    return () => { active = false }
  }, [url, attempt])
  const length = times ?? info?.times
  const main = gameEstimate({...game, hours: game.hours ?? null}, length)?.minutes
  const release = info?.release ?? game.release
  const genre = game.genre || info?.genre
  const artwork = {title: game.title, cover: coverSource(game) || info?.cover || ''}
  const fallback = store === 'PSN' ? 'https://store.playstation.com/en-us/search/' + encodeURIComponent(game.title)
    : 'https://store.steampowered.com/search/?term=' + encodeURIComponent(game.title)
  return <article className="game-info">
    <Gallery key={url + attempt} info={info} game={artwork}/>
    <div className="info-content">
      <header>
        <span className="poster"><Cover game={artwork}/></span>
        <div>
          <h2 id="dialog-title" dir="auto">{game.title}</h2>
          <p>{[game.platform, genre, release].filter(Boolean).join('  ·  ')}</p>
        </div>
      </header>
      {storeLinks}
      {children}
      {!info ? <Skeleton view="lines"/> :
        info.description ? <p className="game-description" dir="auto">{info.description}</p> :
        <p className="muted">No store description available. <button className="link" onClick={() => setAttempt(attempt + 1)}>Try again</button></p>}
      {!!(main || length?.extra || length?.complete) && <dl className="info-length">
        {!!main && <div><dt>Main story</dt><dd>{duration(main)}</dd></div>}
        {!!length?.extra && <div><dt>With extras</dt><dd>{duration(length.extra)}</dd></div>}
        {!!length?.complete && <div><dt>Completionist</dt><dd>{duration(length.complete)}</dd></div>}
      </dl>}
      <footer>
        {info?.developer && <p>Developer <b>{info.developer}</b></p>}
        {info?.publisher && info.publisher !== info.developer && <p>Publisher <b>{info.publisher}</b></p>}
        {!storeLinks && <a className="link" target="_blank" rel="noreferrer" href={info?.store || fallback}>
          {info?.store ? info.store.includes('playstation.com') ? 'PlayStation Store' : 'Steam' : 'Search store'} <ExternalLink size={14}/>
        </a>}
      </footer>
      {notes}
    </div>
  </article>
}
