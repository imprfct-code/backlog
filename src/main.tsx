import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ChartNoAxesColumn, ChevronUp, Clock3, CloudDownload, Dices, Heart, Layers,
  LibraryBig, Menu, PanelLeft, Plus, X,
} from 'lucide-react'
import { resolveStatus, statuses, type Game, type GameInput, type Status, type User } from '../shared'
import { api } from './api'
import { guestGames, guestKey } from './games'
import { Modal, GameStatus } from './ui'
import { TierList } from './TierList'
import { Library, Stats } from './Library'
import { GameDialog } from './GameDialog'
import { Picker } from './Picker'
import { AccountDialog } from './AccountDialog'
import { ImportDialog } from './ImportDialog'
import 'geist/css/sans.css'
import './style.css'

const pages = { Library: LibraryBig, Favorites: Heart, 'Tier list': Layers, Statistics: ChartNoAxesColumn }
type Page = keyof typeof pages | Status
type Dialog = 'account' | 'import' | 'random' | 'time' | 'add' | 'samples' | Game
type Session = {user: User | null}

function App() {
  const [session, setSession] = useState<Session>()
  const [games, setGames] = useState<Game[]>([])
  const [failure, setFailure] = useState(false)
  const [page, setPage] = useState<Page>('Library')
  const [dialog, setDialog] = useState<Dialog>()
  const [notice, setNotice] = useState('')
  const [drawer, setDrawer] = useState(false)
  const [collapsed, setCollapsed] = useState(localStorage.getItem('backlog.collapse') === 'true')
  const [revision, setRevision] = useState(0)
  const user = session?.user

  async function openLibrary(next: Session) {
    setSession(undefined)
    const library = next.user ? (await api<{games: Game[]}>('/api/games')).games : guestGames()
    setGames(library)
    setSession(next)
  }

  useEffect(() => {
    api<Session>('/api/session').then(openLibrary).catch(() => setFailure(true))
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3400)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!drawer) return
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setDrawer(false)
    }
    const desktop = matchMedia('(min-width: 911px)')
    const dismiss = () => setDrawer(false)
    window.addEventListener('keydown', closeOnEscape)
    desktop.addEventListener('change', dismiss)
    return () => {
      window.removeEventListener('keydown', closeOnEscape)
      desktop.removeEventListener('change', dismiss)
    }
  }, [drawer])

  function navigate(next: Page) {
    setDrawer(false)
    setPage(next)
    window.scrollTo(0, 0)
  }

  function showLibrary() {
    setPage('Library')
    setDialog(undefined)
    setRevision(value => value + 1)
  }
  function replace(next: Game[]) {
    if (!user) localStorage.setItem(guestKey, JSON.stringify(next))
    setGames(next)
  }
  async function update(game: Game, changes: Partial<GameInput>) {
    const saved = user
      ? (await api<{game: Game}>('/api/games/' + game.id, 'PATCH', changes)).game
      : resolveStatus({...game, ...changes})
    const apply = (items: Game[]) => items.map(item => item.id === game.id ? saved : item)
    if (user) setGames(apply)
    else replace(apply(games))
  }
  async function setStatuses(ids: string[], status: Status | 'auto') {
    if (user) {
      const result = await api<{games: Game[]}>('/api/games/status', 'POST', {ids, status})
      setGames(result.games)
    } else {
      const selected = new Set(ids)
      replace(games.map(game => {
        if (!selected.has(game.id)) return game
        return status === 'auto' ? resolveStatus({...game, statusMode: 'auto'}) : {...game, statusMode: 'manual', status}
      }))
    }
    setNotice(ids.length === 1 ? 'Status updated' : 'Updated ' + ids.length + ' games')
  }

  async function save(data: GameInput, existing?: Game) {
    if (existing) await update(existing, data)
    else {
      const game = user ? (await api<{game: Game}>('/api/games', 'POST', data)).game
        : resolveStatus({...data, id: crypto.randomUUID(), createdAt: Date.now()})
      replace([game, ...games])
      if (page !== 'Tier list') showLibrary()
    }
    setNotice(existing ? 'Changes saved' : data.title + ' added')
    setDialog(undefined)
  }
  async function remove(game: Game) {
    if (user) await api('/api/games/' + game.id, 'DELETE')
    replace(games.filter(item => item.id !== game.id))
    setDialog(undefined)
    setNotice('Game removed')
  }

  if (failure) return (
    <div className="loading stack"><p>Could not load your library.</p>
      <button className="btn" onClick={() => location.reload()}>Try again</button>
    </div>
  )
  if (!session) return <div className="loading"><img src="/mark.svg" width={44} alt="Loading Backlog"/></div>

  const close = () => setDialog(undefined)
  const open = (next: Dialog) => { setDrawer(false); setDialog(next) }
  const library = games.filter(game => page === 'Library' || (page === 'Favorites' ? game.favorite : page === game.status))
  const toggleSidebar = () => {
    setCollapsed(!collapsed)
    localStorage.setItem('backlog.collapse', String(!collapsed))
  }
  const add = () => setDialog('add')
  const hasSamples = !user && games.some(game => game.id.startsWith('sample-'))

  return (
    <>
      <div className={'workspace' + (collapsed ? ' collapsed' : '') + (drawer ? ' drawer' : '')}>
        {drawer && <button className="backdrop" aria-label="Close menu" onClick={() => setDrawer(false)}/>}
        <aside className="sidebar">
          <div className="sidebar-top">
            <button className="brand" onClick={() => navigate('Library')}><img src="/mark.svg" width={26} alt=""/>backlog</button>
            <button className="icon-btn desktop-only" aria-label="Collapse sidebar" onClick={toggleSidebar}><PanelLeft size={17}/></button>
            <button className="icon-btn mobile-only" aria-label="Close navigation" onClick={() => setDrawer(false)}><X size={17}/></button>
          </div>
          <nav>
            {Object.entries(pages).map(([name, Icon]) => (
              <button key={name} aria-current={page === name ? 'page' : undefined} onClick={() => navigate(name as Page)}>
                <Icon size={17}/>{name}
                {name === 'Library' && <span className="nav-count">{games.length}</span>}
                {name === 'Favorites' && <span className="nav-count">{games.filter(game => game.favorite).length}</span>}
              </button>
            ))}
            <h3>By status</h3>
            {statuses.map(status =>
              <button key={status} aria-current={page === status ? 'page' : undefined} onClick={() => navigate(status)}>
                <GameStatus status={status}/><span className="nav-count">{games.filter(g => g.status === status).length}</span>
              </button>
            )}
            <h3>Play next</h3>
            <button onClick={() => open('random')}><Dices size={17}/>Random pick</button>
            <button onClick={() => open('time')}><Clock3 size={17}/>Pick by time</button>
          </nav>
          <div className="account-area">
            {hasSamples && <button className="clear-samples" onClick={() => open('samples')}>Clear sample games</button>}
            <button className="account" aria-label={user ? 'My account' : 'Sign in'} onClick={() => open('account')}>
              {user ? <span className="avatar">{user.name[0].toUpperCase()}</span> : <img alt="" src="/guest.svg" width={30} height={30}/>}
              <span className="name">{user ? user.name : 'Guest'}<small>{user ? 'Account settings' : 'Sign in or register'}</small></span>
              <ChevronUp size={15}/>
            </button>
          </div>
        </aside>
        <main inert={drawer}>
          <div className="page-top">
            <button className="icon-btn mobile-only" aria-label="Open menu" onClick={() => setDrawer(true)}><Menu size={20}/></button>
            {collapsed && <button className="icon-btn desktop-only" aria-label="Expand sidebar" onClick={toggleSidebar}><PanelLeft size={18}/></button>}
            <h1>{page}</h1>
            {page !== 'Tier list' && page !== 'Statistics' && <span className="count">{library.length}</span>}
            <div className="page-actions">
              <button className="btn" aria-label="Import" onClick={() => open('import')}><CloudDownload size={16}/><span>Import</span></button>
              <button className="btn primary" aria-label="Add game" onClick={add}><Plus size={16}/><span>Add game</span></button>
            </div>
          </div>
          {page === 'Tier list' ? <TierList guest={!user} games={games} add={add}/> :
            page === 'Statistics' ? <Stats games={games}/> :
              <Library key={page + revision} games={library} page={page} add={add} edit={setDialog}
                setStatuses={setStatuses} goToLibrary={() => navigate('Library')}
                toggleFavorite={game => update(game, {favorite: !game.favorite}).catch(err => setNotice(err.message))} />}
        </main>
      </div>
      {dialog && (
        <Modal close={close} key={typeof dialog === 'string' ? dialog : dialog.id}>
          {dialog === 'account' && <AccountDialog user={user ?? null} onClose={close} onChange={next => {
            openLibrary({user: next}).catch(() => setFailure(true))
            if (!next) setNotice('Signed out')
            else setNotice(user ? 'Account updated' : 'Signed in as ' + next.name)
            showLibrary()
          }}/>}
          {dialog === 'import' && <ImportDialog guest={!user} signIn={() => setDialog('account')} finish={result => {
            setGames(result.games)
            showLibrary()
            setNotice(result.added + ' added, ' + result.updated + ' updated')
          }}/>}
          {(dialog === 'add' || typeof dialog === 'object') &&
            <GameDialog game={dialog === 'add' ? undefined : dialog} save={save} remove={remove}/>}
          {(dialog === 'time' || dialog === 'random') && <Picker games={games} timed={dialog === 'time'} edit={setDialog}
            add={add} start={async game => {
              if (game.status !== 'Playing') await update(game, {status: 'Playing', statusMode: 'manual'})
              setNotice('Now playing ' + game.title)
              showLibrary()
            }}/>}
          {dialog === 'samples' && <div className="stack">
            <h2 id="dialog-title">Remove sample games?</h2>
            <p>Your own games will stay. This also removes changes to the samples.</p>
            <button className="btn danger" onClick={() => {
              replace(games.filter(game => !game.id.startsWith('sample-')))
              showLibrary()
            }}>Remove samples</button>
          </div>}
        </Modal>
      )}
      {notice && <div role="status" className="toast">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><X size={15}/></button></div>}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App/>)
