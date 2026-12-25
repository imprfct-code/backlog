import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Gamepad2, Monitor, X } from 'lucide-react'
import { automaticStatus, statuses, type Game, type GameInput, type Platform, type Status } from '../shared'

export function Modal({children, close, labelledBy = 'dialog-title'}: {children: ReactNode, close: () => void, labelledBy?: string}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog ref={dialog} aria-labelledby={labelledBy}
      onCancel={event => { event.preventDefault(); close() }} onClick={event => { if (event.target === dialog.current) close() }}>
      <div className="dialog-body">
        <button type="button" className="icon-btn close" onClick={close} aria-label="Close"><X size={19} /></button>
        {children}
      </div>
    </dialog>
  )
}

export function PlatformIcon({ platform }: {platform: Platform}) {
  if (platform === 'Steam') return (
    <svg role="img" aria-label="Steam" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 0A12 12 0 0 0 .03 11.2l6.45 2.66a3.4 3.4 0 0 1 2-.56l2.87-4.16a4.56 4.56 0 1 1 4.56 4.61l-4.1 2.93a3.48 3.48 0 0 1-6.88.73L.36 15.5A12 12 0 1 0 12 0Zm3.9 12.29a3.06 3.06 0 1 0 0-6.12 3.06 3.06 0 0 0 0 6.12Zm0-.76a2.3 2.3 0 1 1 0-4.6 2.3 2.3 0 0 1 0 4.6ZM6.6 18.63a2.62 2.62 0 1 0 1.06-4.36l1.56.65a1.94 1.94 0 1 1-1.5 3.58l-1.68-.7c.12.29.33.58.56.83Z" fillRule="evenodd" />
    </svg>
  )
  if (platform === 'PSN') return (
    <svg role="img" aria-label="PlayStation" viewBox="0 0 24 24" fill="currentColor">
      <path d="M8.99 2.42v17.17l3.89 1.24V6.42c0-.67.3-1.11.78-.96.64.19.76.81.76 1.47v5.75c2.41 1.17 4.32 0 4.32-3.08 0-3.18-1.12-4.59-4.38-5.72-1.51-.5-4.3-1.35-5.37-1.46ZM13.85 18.3l6.26-2.21c.71-.27.83-.63.25-.82-.59-.2-1.64-.14-2.37.12l-4.14 1.45v-2.36l.24-.08c2.25-.79 4.73-.98 7.13-.4 2.67.5 3.74 1.91 1.82 2.91-1 .51-5.85 2.2-9.19 3.4ZM7.96 13.16l-5.97 2.12C.34 15.87-.2 16.82.07 17.5c.28.7 1.6 1.21 3.3 1.5 1.42.24 3.04.2 4.59-.18V16.7l-1.22.45c-.72.25-1.78.3-2.36.11-.59-.19-.48-.56.25-.82l3.33-1.19Z" />
    </svg>
  )
  return platform === 'Other' ? <Monitor aria-label="Other" /> : <Gamepad2 aria-label={platform}/>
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

export function StatusOptions({game}: {game?: Game}) {
  return <>
    <option value="auto">Automatic{game && ' · ' + automaticStatus(game)}</option>
    {statuses.map(item => <option key={item} value={item}>{item === 'Completed' ? 'Completed · Story finished' : item}</option>)}
  </>
}
