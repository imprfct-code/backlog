import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Bell, CheckCheck, Heart, MessageCircle, PartyPopper, Tag } from 'lucide-react'
import type { Inbox, InboxItem, ReviewThread } from '../shared'
import { api } from './api'
import { Modal, MoreButton } from './ui'
import { Skeleton } from './Skeleton'
import './notifications.css'

const Review = lazy(() => import('./Feed').then(module => ({default: module.Review})))
const icons = {like: Heart, comment: MessageCircle, release: PartyPopper, sale: Tag}
const date = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeStyle: 'short'})

function summary(item: InboxItem) {
  switch (item.kind) {
    case 'like': return <><bdi>{item.actor}</bdi> liked your review of <bdi>{item.title}</bdi></>
    case 'comment': return <><bdi>{item.actor}</bdi> commented on your review of <bdi>{item.title}</bdi></>
    case 'release': return <><bdi>{item.title}</bdi> is out now</>
    case 'sale': return <><bdi>{item.title}</bdi> is on sale</>
  }
}

export default function Notifications() {
  const [unread, setUnread] = useState(0)
  const checkedAt = useRef(0)
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<InboxItem[]>([])
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [thread, setThread] = useState<ReviewThread>()

  useEffect(() => {
    if (open) return
    let active = true
    function refresh() {
      if (document.hidden || Date.now() - checkedAt.current < 30_000) return
      checkedAt.current = Date.now()
      api<Pick<Inbox, 'unread'>>('/api/notifications?count=1')
        .then(result => { if (active) setUnread(result.unread) }).catch(() => {})
    }
    refresh()
    const timer = setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [open])

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not load notifications.')
    } finally {
      setBusy(false)
    }
  }

  async function load(before?: number) {
    const result = await api<Inbox>('/api/notifications' + (before ? '?before=' + before : ''))
    checkedAt.current = Date.now()
    setItems(before ? [...items, ...result.items] : result.items)
    setUnread(result.unread)
    setMore(result.more)
  }

  async function mark(item?: InboxItem) {
    const body = item ? {id: item.id} : {through: items[0].id}
    const result = await api<Pick<Inbox, 'unread'>>('/api/notifications/read', 'POST', body)
    checkedAt.current = Date.now()
    setUnread(result.unread)
    setItems(items.map(row => !item || row.id === item.id ? {...row, seen: true} : row))
  }

  async function view(item: InboxItem) {
    if (!item.seen) await mark(item)
    if (item.kind === 'like' || item.kind === 'comment') setThread(await api<ReviewThread>('/api/reviews/' + item.gameId))
    else {
      setOpen(false)
      location.assign('/wishlist#' + encodeURIComponent('wish-' + item.title))
    }
  }

  return <>
    <button className="bell" aria-label={unread ? 'Notifications, ' + unread + ' unread' : 'Notifications'}
      title="Notifications" aria-haspopup="dialog" onClick={() => {
        setOpen(true)
        setThread(undefined)
        if (!busy) {
          setItems([])
          void run(() => load())
        }
      }}>
      <Bell size={19}/>{unread > 0 && <b>{unread > 99 ? '99+' : unread}</b>}
    </button>
    {open && createPortal(<Modal close={() => setOpen(false)}>
      <div className="inbox">
        {thread ? <>
          <button className="link row" onClick={() => setThread(undefined)}><ArrowLeft size={15}/>Notifications</button>
          <h2 id="dialog-title">Your review</h2>
          <Suspense fallback={<Skeleton view="lines"/>}>
            <Review review={thread.review} comments={thread.comments} byline={false}/>
          </Suspense>
        </> : <>
          <div className="row inbox-heading">
            <h2 id="dialog-title">Notifications</h2>
            {unread > 0 && items.length > 0 && <button className="row link" disabled={busy} onClick={() => run(() => mark())}>
              <CheckCheck size={16}/>Mark all as read
            </button>}
          </div>
          {error && <p role="alert" className="error">{error} <button className="link" onClick={() => run(() => load())}>Try again</button></p>}
          {!items.length && !error && (busy ? <Skeleton view="rows"/> :
            <p className="muted">No notifications</p>)}
          {items.map(item => {
            const Icon = icons[item.kind]
            return <button key={item.id} className="inbox-item" data-unread={!item.seen} data-kind={item.kind}
              disabled={busy} onClick={() => run(() => view(item))}>
              <Icon size={18}/>
              <span>{summary(item)}
                {item.body && <span dir="auto">{item.kind === 'sale' ? item.body.replaceAll(' · ', ' ') : item.body}</span>}
                <time dateTime={new Date(item.createdAt).toISOString()}>{!item.seen && 'Unread, '}{date.format(item.createdAt)}</time>
              </span>
            </button>
          })}
          {more && items.length > 0 && <MoreButton items="notifications" disabled={busy} onClick={() => run(() => load(items.at(-1)?.id))}/>}
        </>}
      </div>
    </Modal>, document.body)}
  </>
}
