import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChartNoAxesColumn, ChevronDown, Clock3, CloudDownload, Dices, Heart, LibraryBig, X } from 'lucide-react'
import type { Game, GameInput, User } from '../shared'
import { api } from './api'
import { guestGames, guestKey } from './games'
import { Modal } from './ui'
import { Library, Stats } from './Library'
import { GameDialog } from './GameDialog'
import { Picker } from './Picker'
import { AccountDialog } from './AccountDialog'
import { ImportDialog } from './ImportDialog'
import 'geist/css/sans.css'
import './style.css'

const pages = { Library: LibraryBig, Favorites: Heart, Stats: ChartNoAxesColumn }
type Page = keyof typeof pages
type Dialog = 'account' | 'import' | 'random' | 'time' | 'add' | 'samples' | Game
type Session = {user: User | null}

function App() {
  const [session, setSession] = useState<Session>()
  const [games, setGames] = useState<Game[]>([])
  const [failure, setFailure] = useState(false)
  const [page, setPage] = useState<Page>('Library')
  const [dialog, setDialog] = useState<Dialog>()
  const [notice, setNotice] = useState('')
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
      : {...game, ...changes}
    const apply = (items: Game[]) => items.map(item => item.id === game.id ? saved : item)
    if (user) setGames(apply)
    else replace(apply(games))
  }
  async function save(data: GameInput, existing?: Game) {
    if (existing) await update(existing, data)
    else {
      const game = user ? (await api<{game: Game}>('/api/games', 'POST', data)).game
        : {...data, id: crypto.randomUUID(), createdAt: Date.now()}
      replace([game, ...games])
      showLibrary()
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
  const add = () => setDialog('add')
  const hasSamples = !user && games.some(game => game.id.startsWith('sample-'))

  return (
    <>
      <header>
        <div className="wrap bar">
          <button className="brand" onClick={() => setPage('Library')}><img src="/mark.svg" width={30} alt=""/>backlog</button>
          <nav>
            {Object.entries(pages).map(([name, Icon]) => (
              <button key={name} aria-current={page === name ? 'page' : undefined} onClick={() => setPage(name as Page)}>
                <Icon size={17} />{name}
              </button>
            ))}
          </nav>
          <div className="actions">
            <button className="import" onClick={() => setDialog('import')}><CloudDownload size={18}/>Import</button>
            <button className="account" title={user ? 'My account' : 'Sign in or create an account'} aria-label={user ? 'My account' : 'Sign in'} onClick={() => setDialog('account')}>
              {user ? <span className="avatar">{user.name[0].toUpperCase()}</span> : <img alt="" src="/guest.svg" width={31} height={31}/>}
              <span className="name">{user ? user.name : 'Guest'}</span><ChevronDown size={14}/>
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {page === 'Library' && (
          <section className="hero">
            <h1>What to play next?</h1>
            <div className="row">
              <button className="btn primary" onClick={() => setDialog('random')}><Dices size={19}/>Random pick</button>
              <button className="btn timed" onClick={() => setDialog('time')}><Clock3 size={17}/>Pick by time</button>
            </div>
          </section>
        )}
        {page === 'Stats' ? <Stats games={games}/> :
          <Library key={page + revision} games={games} favorites={page === 'Favorites'} add={add} edit={setDialog}
            toggleFavorite={game => update(game, {favorite: !game.favorite}).catch(err => setNotice(err.message))} />}
        {hasSamples && <footer>
          Guest library · Saved on this device
          <button className="link" onClick={() => setDialog('samples')}>Clear sample games</button>
        </footer>}
      </main>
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
              if (game.status !== 'Playing') await update(game, {status: 'Playing'})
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
