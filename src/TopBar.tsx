import { CircleUserRound, Dices, Hourglass } from 'lucide-react'
import { Avatar } from './Avatar'
import type { User } from '../shared'

const pages = ['Discover', 'Library', 'Wishlist', 'Tier list', 'Statistics'] as const
export type Page = typeof pages[number]

type Props = {
  page: Page
  showPickers: boolean
  user?: User | null
  navigate: (page: Page) => void
  open: (dialog: 'account' | 'random' | 'time') => void
}

export function TopBar({page, showPickers, user, navigate, open}: Props) {
  return (
    <header className="topbar">
      <button className="brand" onClick={() => navigate(user ? 'Library' : 'Discover')}>
        <img src="/mark.svg" width={30} alt=""/>backlog
      </button>
      <nav>
        {pages.map(name => <button key={name} aria-current={page === name ? 'page' : undefined}
          onClick={() => navigate(name)}>{name}</button>)}
      </nav>
      <div className="play-menu">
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
        <button className="account" aria-label={user ? 'My account' : 'Sign in'} onClick={() => open('account')}>
          {user ? <Avatar user={user}/> :
            <><CircleUserRound size={19}/>Sign in</>}
        </button>
      </div>
    </header>
  )
}
