import {
  Bookmark, CalendarDays, ChartNoAxesColumn, ChevronRight, CircleUserRound, CloudDownload, Compass,
  Dices, Hourglass, LibraryBig, ListOrdered, Menu, Plus,
} from 'lucide-react'
import { Avatar } from './Avatar'
import { Notifications } from './Notifications'
import { ActiveMark } from './ui'
import type { User } from '../shared'

const pages = ['Discover', 'Library', 'Wishlist', 'Tier list', 'Statistics'] as const
export type Page = typeof pages[number] | 'Profile'

type Props = {
  page: Page
  showPickers: boolean
  user?: User | null
  preload: (page: Page) => void
  navigate: (page: Page) => void
  open: (dialog: 'account' | 'random' | 'time' | 'add' | 'import' | 'menu' | 'plan') => void
}

export function MobileNav({page, open, navigate, preload}: Pick<Props, 'page' | 'open' | 'navigate' | 'preload'>) {
  return <nav className="mobile-nav" aria-label="Main">
    <button onPointerDown={() => preload('Discover')} aria-current={page === 'Discover' ? 'page' : undefined} onClick={() => navigate('Discover')}>
      <Compass/><span>Discover</span>
    </button>
    <button onPointerDown={() => preload('Library')} aria-current={page === 'Library' ? 'page' : undefined} onClick={() => navigate('Library')}>
      <LibraryBig/><span>Library</span>
    </button>
    <button className="mobile-add" aria-label={page === 'Tier list' ? 'Add to tier list' : 'Add game'} onClick={() => open('add')}>
      <Plus/>
    </button>
    <button onPointerDown={() => preload('Wishlist')} aria-current={page === 'Wishlist' ? 'page' : undefined} onClick={() => navigate('Wishlist')}>
      <Bookmark/><span>Wishlist</span>
    </button>
    <button onPointerDown={() => preload('Tier list')} aria-current={page === 'Tier list' ? 'page' : undefined} onClick={() => navigate('Tier list')}>
      <ListOrdered/><span>Tier list</span>
    </button>
  </nav>
}

export function MobileMenu({navigate, open, user, hasPlan}: Pick<Props, 'navigate' | 'open' | 'user'> & {hasPlan: boolean}) {
  return <div className="mobile-menu">
    <h2 id="dialog-title">More</h2>
    {user && <button onClick={() => navigate('Profile')}><Avatar user={user}/>My profile<ChevronRight/></button>}
    <button onClick={() => navigate('Statistics')}><ChartNoAxesColumn/>Statistics<ChevronRight/></button>
    {hasPlan && <button onClick={() => open('plan')}><CalendarDays/>Play plan<ChevronRight/></button>}
    <button onClick={() => open('random')}><Dices/>Random pick<ChevronRight/></button>
    <button onClick={() => open('time')}><Hourglass/>Pick by time<ChevronRight/></button>
    <button onClick={() => open('import')}><CloudDownload/>Import games<ChevronRight/></button>
    <button onClick={() => open('account')}><CircleUserRound/>{user ? 'My account' : 'Sign in'}<ChevronRight/></button>
  </div>
}

export function TopBar({page, showPickers, user, navigate, open, preload}: Props) {
  return (
    <header className="topbar">
      <button className="brand" onClick={() => navigate(user ? 'Library' : 'Discover')}>
        <span className="brand-stack"><img src="/mark.svg" width={34} alt=""/></span>backlog
      </button>
      <nav>
        {pages.map(name => <button key={name} aria-current={page === name ? 'page' : undefined}
          onPointerEnter={() => preload(name)} onFocus={() => preload(name)} onClick={() => navigate(name)}>
          {name}
          {page === name && <ActiveMark group="primary-nav"/>}
        </button>)}
      </nav>
      <div className="play-menu">
        {user && <Notifications key={user.id}/>}
        <button className="mobile-more" aria-label="More" aria-haspopup="dialog" onClick={() => open('menu')}>
          <Menu size={22}/>
        </button>
        {showPickers && <>
          <button aria-label="Random pick" title="Random pick" onClick={() => open('random')}>
            <Dices size={18}/>
            <span>Random pick</span>
          </button>
          <button aria-label="Pick by time" title="Pick by time" onClick={() => open('time')}>
            <Hourglass size={18}/>
            <span>Pick by time</span>
          </button>
        </>}
        <button className="account" onPointerEnter={() => { if (user) preload('Profile') }} aria-label={user ? 'My profile' : 'Sign in'} onClick={() => user ? navigate('Profile') : open('account')}>
          {user ? <Avatar user={user}/> :
            <><CircleUserRound size={19}/>Sign in</>}
        </button>
      </div>
    </header>
  )
}
