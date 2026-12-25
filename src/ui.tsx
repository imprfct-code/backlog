import * as motion from 'motion/react-m'
import { createContext, type RefObject, useEffect, useRef, useState, type ReactNode } from 'react'
import { Gamepad2, X } from 'lucide-react'
import { siEpicgames, siNintendoswitch, siPlaystation, siSteam, siXbox } from 'simple-icons'
import { type GameInput, type Platform, type Status } from '../shared'

export const DialogContainer = createContext<RefObject<HTMLDialogElement | null> | undefined>(undefined)

export function ActiveMark({group}: {group: string}) {
  return <motion.span layoutId={group} className="active-mark" aria-hidden="true"/>
}

export function Modal({children, close, labelledBy = 'dialog-title'}: {children: ReactNode, close: () => void, labelledBy?: string}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    const body = element.querySelector<HTMLElement>('.dialog-body')!
    const observer = new ResizeObserver(() => {
      element.style.height = body.offsetHeight + element.clientTop * 2 + 'px'
    })
    observer.observe(body)
    return () => {
      observer.disconnect()
      element.close()
    }
  }, [])
  return (
    <dialog ref={dialog} aria-labelledby={labelledBy}
      onCancel={event => { event.preventDefault(); close() }} onClick={event => { if (event.target === dialog.current) close() }}>
      <div className="dialog-body">
        <button type="button" className="icon-btn close" onClick={close} aria-label="Close"><X size={19} /></button>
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

export function Cover({game}: {game: Pick<GameInput, 'title' | 'cover'>}) {
  const [missing, setMissing] = useState('')
  if (!game.cover || missing === game.cover) {
    const id = game.cover.match(/steamstatic\.com\/store_item_assets\/steam\/apps\/(\d+)\/library_600x900\.jpg$/)?.[1]
    if (id) return <SteamHeader appId={id} title={game.title}/>
    return <span className="placeholder"><Gamepad2 size={28}/>{game.title}</span>
  }
  return <img src={game.cover} alt="" loading="lazy" onError={() => setMissing(game.cover)} />
}

export function GameStatus({status}: {status: Status}) {
  return <span className="status" data-status={status}>{status}</span>
}

function SteamHeader({appId, title}: {appId: string, title: string}) {
  const [failed, setFailed] = useState(false)
  if (failed) return <span className="placeholder"><Gamepad2 size={28}/>{title}</span>
  const url = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/' + appId + '/header.jpg'
  return <span className="steam-header">
    <img src={url} alt="" onError={() => setFailed(true)}/>
    <img src={url} alt=""/>
  </span>
}
