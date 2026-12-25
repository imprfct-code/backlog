import type { User } from '../shared'

const pages = ['Discover', 'Library', 'Tier list', 'Statistics'] as const
export type Page = typeof pages[number]

type Props = {
  page: Page
  user?: User | null
  navigate: (page: Page) => void
  open: (dialog: 'account' | 'random' | 'time') => void
}

export function TopBar({page, user, navigate, open}: Props) {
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
        <button aria-label="Random pick" title="Random pick" onClick={() => open('random')}>
          <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path fillRule="evenodd" d="M2 1h12v1h1v12h-1v1H2v-1H1V2h1zM3 3v10h10V3z"/>
            <path d="M4 4h2v2H4zm6 0h2v2h-2zM7 7h2v2H7zm-3 3h2v2H4zm6 0h2v2h-2z"/>
          </svg>
          <span>Random pick</span>
        </button>
        <button aria-label="Pick by time" title="Pick by time" onClick={() => open('time')}>
          <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M2 1h12v2h-1v3h-2V3H5v3H3V3H2zm1 9h2v3h1v-2h4v2h1v-3h2v3h1v2H2v-2h1zm2-4h2V5h2v1h2v1H9v2h2v1H5V9h2V7H5z"/>
          </svg>
          <span>Pick by time</span>
        </button>
        <button className="account" aria-label={user ? 'My account' : 'Sign in'} onClick={() => open('account')}>
          {user ? <span className="avatar">{user.name[0].toUpperCase()}</span> :
            <><img alt="" src="/guest.svg" width={27} height={27}/>Sign in</>}
        </button>
      </div>
    </header>
  )
}
