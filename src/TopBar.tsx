import {
  CalendarDays, ChartNoAxesColumn, ChevronRight, CircleUserRound, CloudDownload,
  Dices, Hourglass, Menu,
} from 'lucide-react'
import { lazy, Suspense, type KeyboardEvent, type ReactNode } from 'react'
import { Avatar } from './Avatar'
import { ActionMenu } from './ActionMenu'
import { PixelIcon } from './PixelIcon'
import type { User } from '../shared'

const pages = ['Discover', 'Library', 'Wishlist', 'Tier list', 'Statistics'] as const
const Notifications = lazy(() => import('./Notifications'))
export type Page = typeof pages[number] | 'Profile'

const icons = {Discover: 'compass', Library: 'library', Wishlist: 'bookmark', 'Tier list': 'tiers', Statistics: 'chart'} as const

function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.metaKey || event.ctrlKey) return
  const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
  if (!step) return
  const buttons = [...event.currentTarget.querySelectorAll('button')]
  const index = buttons.findIndex(button => button === event.target)
  if (index < 0) return
  event.preventDefault()
  buttons[(index + step + buttons.length) % buttons.length]?.focus()
}

type Props = {
  page: Page
  showPickers: boolean
  background?: ReactNode
  user?: User | null
  preload: (page: Page) => void
  navigate: (page: Page) => void
  open: (dialog: 'account' | 'random' | 'time' | 'add' | 'import' | 'menu' | 'plan') => void
}

export function MobileNav({page, open, navigate, preload}: Pick<Props, 'page' | 'open' | 'navigate' | 'preload'>) {
  return <nav className="mobile-nav" aria-label="Main" onKeyDown={moveFocus}>
    <button onPointerDown={() => preload('Discover')} aria-current={page === 'Discover' ? 'page' : undefined} onClick={() => navigate('Discover')}>
      <PixelIcon name="compass"/><span>Discover</span>
    </button>
    <button onPointerDown={() => preload('Library')} aria-current={page === 'Library' ? 'page' : undefined} onClick={() => navigate('Library')}>
      <PixelIcon name="library"/><span>Library</span>
    </button>
    <button className="mobile-add" aria-label={page === 'Tier list' ? 'Add to tier list' : 'Add game'} onClick={() => open('add')}>
      <PixelIcon name="plus"/>
    </button>
    <button onPointerDown={() => preload('Wishlist')} aria-current={page === 'Wishlist' ? 'page' : undefined} onClick={() => navigate('Wishlist')}>
      <PixelIcon name="bookmark"/><span>Wishlist</span>
    </button>
    <button onPointerDown={() => preload('Tier list')} aria-current={page === 'Tier list' ? 'page' : undefined} onClick={() => navigate('Tier list')}>
      <PixelIcon name="tiers"/><span>Tier list</span>
    </button>
  </nav>
}

export function MobileMenu({navigate, open, user, hasPlan}: Pick<Props, 'navigate' | 'open' | 'user'> & {hasPlan: boolean}) {
  return <div className="mobile-menu">
    <h2 id="dialog-title">More</h2>
    <button onClick={() => open('random')}><Dices/>Pick a game<ChevronRight/></button>
    <button onClick={() => open('time')}><Hourglass/>Pick by time<ChevronRight/></button>
    {hasPlan && <button onClick={() => open('plan')}><CalendarDays/>Play plan<ChevronRight/></button>}
    <button onClick={() => navigate('Statistics')}><ChartNoAxesColumn/>Statistics<ChevronRight/></button>
    <button onClick={() => open('import')}><CloudDownload/>Import games<ChevronRight/></button>
    {user && <button onClick={() => open('account')}><CircleUserRound/>My account<ChevronRight/></button>}
  </div>
}

export function TopBar({page, showPickers, user, navigate, open, preload, background}: Props) {
  return (
    <header className="topbar">
      <button className="brand" onClick={() => navigate(user ? 'Library' : 'Discover')}>
        <img src="/mark.svg?v=6" width={32} height={32} alt=""/>Backlog
      </button>
      <nav aria-label="Main" onKeyDown={moveFocus}>
        {pages.map(name => <button key={name} aria-current={page === name ? 'page' : undefined}
          onPointerEnter={() => preload(name)} onFocus={() => preload(name)} onClick={() => navigate(name)}>
          <PixelIcon name={icons[name]} size={16}/>{name}
        </button>)}
      </nav>
      <div className="play-menu">
        {user && <Suspense fallback={<span className="bell" aria-hidden="true"/>}>
          <Notifications key={user.id}/>
        </Suspense>}
        {showPickers && <ActionMenu label="Play" className="play-trigger" items={[
          {label: 'Pick a game', icon: <Dices size={16}/>, onClick: () => open('random')},
          {label: 'Pick by time', icon: <Hourglass size={16}/>, onClick: () => open('time')},
        ]}>
          <PixelIcon name="pad" size={21}/>Play<PixelIcon name="down" size={12}/>
        </ActionMenu>}
        <div className="account-slot">
          <button className="account" onPointerEnter={() => { if (user) preload('Profile') }} aria-label={user ? 'My profile' : 'Sign in'} onClick={() => user ? navigate('Profile') : open('account')}>
            {user ? <Avatar user={user}/> : <><PixelIcon name="user"/>Sign in</>}
          </button>
          {background}
        </div>
        <button className="mobile-more" aria-label="More" aria-haspopup="dialog" onClick={() => open('menu')}>
          <Menu size={22}/>
        </button>
      </div>
    </header>
  )
}
