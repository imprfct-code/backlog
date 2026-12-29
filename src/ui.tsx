import * as motion from 'motion/react-m'
import { createContext, type PointerEvent, type RefObject, useEffect, useEffectEvent, useRef, useState, type ReactNode, type ComponentProps } from 'react'
import { Gamepad2, Infinity as InfinityIcon } from 'lucide-react'
import { PixelIcon } from './PixelIcon'
import { siEpicgames, siNintendoswitch, siPlaystation, siSteam, siXbox } from 'simple-icons'
import { coverSource, watchDogs } from '../catalog'
import { type GameInput, type Platform, type Status } from '../shared'

export const DialogContainer = createContext<RefObject<HTMLDialogElement | null> | undefined>(undefined)

export function MoreButton({items = 'games', onClick, disabled}: {
  items?: string, onClick: () => void, disabled?: boolean
}) {
  return <button type="button" className="more" aria-label={'Show more ' + items} disabled={disabled} onClick={onClick}>
    Show more <PixelIcon name="down" size={13}/>
  </button>
}

export function ActiveMark({group}: {group: string}) {
  return <motion.span layoutId={group} className="active-mark" aria-hidden="true"/>
}

export function tiltCover(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const cover = event.currentTarget
  const rect = cover.getBoundingClientRect()
  const x = (event.clientX - rect.left) / rect.width
  const y = (event.clientY - rect.top) / rect.height
  cover.style.setProperty('--light-x', x * 100 + '%')
  cover.style.setProperty('--light-y', y * 100 + '%')
  cover.style.setProperty('--tilt-x', (0.5 - y) * 12 + 'deg')
  cover.style.setProperty('--tilt-y', (x - 0.5) * 16 + 'deg')
}

export function FavoriteHeart({active, size = 17}: {active: boolean, size?: number}) {
  const icon = useRef<HTMLSpanElement>(null)
  const previous = useRef(active)
  useEffect(() => {
    if (previous.current !== active && icon.current) {
      icon.current.dataset.filled = String(active)
      previous.current = active
    }
  }, [active])
  return <span className="favorite-heart" aria-hidden="true" ref={icon}>
    <PixelIcon name={active ? 'heart' : 'heartOutline'} size={size}/>
  </span>
}

export function Modal({children, close, labelledBy = 'dialog-title'}: {children: ReactNode, close: () => void, labelledBy?: string}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    if (document.activeElement === element.querySelector('.close')) element.focus({preventScroll: true})
    const viewport = window.visualViewport
    function fitKeyboard() {
      if (!viewport || viewport.scale !== 1) return
      element.style.setProperty('--visible-height', viewport.height + 'px')
      element.style.setProperty('--keyboard', Math.max(0, innerHeight - viewport.height - viewport.offsetTop) + 'px')
    }
    fitKeyboard()
    viewport?.addEventListener('resize', fitKeyboard)
    viewport?.addEventListener('scroll', fitKeyboard)
    return () => {
      viewport?.removeEventListener('resize', fitKeyboard)
      viewport?.removeEventListener('scroll', fitKeyboard)
      element.close()
    }
  }, [])

  function pull(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return
    const grip = event.currentTarget
    const sheet = dialog.current!
    const start = event.clientY
    grip.setPointerCapture(event.pointerId)
    grip.onpointermove = e => { sheet.style.translate = '0 ' + Math.max(0, e.clientY - start) + 'px' }
    grip.onpointerup = e => { if (e.clientY - start > 72) close() }
    grip.onlostpointercapture = () => {
      sheet.style.translate = ''
      grip.onpointermove = grip.onpointerup = grip.onlostpointercapture = null
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby={labelledBy}
      onCancel={event => { event.stopPropagation(); event.preventDefault(); close() }}
      onClick={event => { if (event.target === dialog.current) close() }}>
      <div className="dialog-dismiss">
        <div className="sheet-grip" aria-hidden="true" onPointerDown={pull}/>
        <button type="button" className="icon-btn close" onClick={close} aria-label="Close"><PixelIcon name="cross" size={18}/></button>
      </div>
      <div className="dialog-body">
        <DialogContainer value={dialog}>{children}</DialogContainer>
      </div>
    </dialog>
  )
}

const brands = {
  Steam: siSteam,
  PSN: siPlaystation,
  Nintendo: siNintendoswitch,
  Xbox: siXbox,
  'Epic Games': siEpicgames,
}

export function PlatformIcon({platform}: {platform: Platform}) {
  if (platform === 'Other') return <Gamepad2 size={16}/>
  const brand = brands[platform]
  return (
    <svg className="brand-icon" data-brand={platform} role="img" aria-label={brand.title}
      viewBox="0 0 24 24" fill="currentColor">
      <path d={brand.path}/>
    </svg>
  )
}

type ArtworkProps = Omit<ComponentProps<'img'>, 'onError'> & {onError?: () => void, onTimeout?: () => void}

export function ArtworkImage({onError, onTimeout, ...props}: ArtworkProps) {
  const ref = useRef<HTMLImageElement>(null)
  const timeout = useEffectEvent(() => (onTimeout ?? onError)?.())
  useEffect(() => {
    const image = ref.current
    if (!image || image.complete || !props.src?.startsWith('https://')) return
    let timer: number
    // Lazy images can stay offscreen for minutes before the browser requests them.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      timer = window.setTimeout(() => {
        if (image.complete) return
        image.removeAttribute('data-pending')
        timeout()
      }, 6000)
    })
    observer.observe(image)
    return () => {
      observer.disconnect()
      clearTimeout(timer)
    }
  }, [props.src])
  return <img {...props} key={props.src} ref={ref} decoding="async" data-pending=""
    onLoad={event => event.currentTarget.removeAttribute('data-pending')}
    onError={event => {
      event.currentTarget.removeAttribute('data-pending')
      onError?.()
    }}/>
}

export function CoverPlaceholder({title, find}: {title: string, find?: () => void}) {
  return <motion.span className="placeholder" viewport={{once: true}} onViewportEnter={find}>
    <Gamepad2 size={28}/><span>{title}</span>
  </motion.span>
}

export function Cover({game}: {game: Pick<GameInput, 'title' | 'cover'>}) {
  const [missing, setMissing] = useState('')
  const src = coverSource(game)
  if (!src || missing === src) {
    const id = game.cover.match(/steamstatic\.com\/store_item_assets\/steam\/apps\/(\d+)\/library_600x900\.jpg$/)?.[1]
    if (id) return <SteamHeader appId={id} title={game.title}/>
    return <CoverPlaceholder title={game.title}/>
  }
  return <ArtworkImage src={src} alt="" loading="lazy" onError={() => setMissing(src)}
    style={src === watchDogs.cover ? {objectFit: 'contain', background: '#101016'} : undefined}/>
}

export function GameStatus({status, iconOnly = false}: {status: Status, iconOnly?: boolean}) {
  return <span key={status} className="status" data-status={status} aria-hidden={iconOnly}>
    {status === 'Continuous' && <InfinityIcon size={16} aria-hidden="true"/>}
    {!iconOnly && status}
  </span>
}

function SteamHeader({appId, title}: {appId: string, title: string}) {
  const [failed, setFailed] = useState(false)
  if (failed) return <CoverPlaceholder title={title}/>
  const url = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/' + appId + '/header.jpg'
  return <span className="steam-header">
    <ArtworkImage src={url} alt="" onError={() => setFailed(true)}/>
    <img src={url} alt=""/>
  </span>
}
