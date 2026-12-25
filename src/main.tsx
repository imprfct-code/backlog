import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import { TopBar, type Page } from './TopBar'
import { NowPlaying, Landscape } from './NowPlaying'
import { resolveStatus, type Game, type GameInput, type GameTimes, type Status, type User } from '../shared'
import { api } from './api'
import { catalog, catalogId } from '../catalog'
import { guestGames, guestKey, newGame } from './games'
import { Modal } from './ui'
import { clearGuestRankings, PublicTierList, TierList } from './TierList'
import { Feed } from './Feed'
import { Library, Stats } from './Library'
import { GameDialog } from './GameDialog'
import { Picker } from './Picker'
import { AccountDialog } from './AccountDialog'
import { ImportDialog } from './ImportDialog'
import 'geist/css/sans.css'
import './style.css'

type Dialog = 'account' | 'import' | 'random' | 'time' | 'add' | 'samples' | Game | { entry: GameInput }
type Session = {user: User | null}

function useTimes(games: Game[]) {
  const [times, setTimes] = useState<Record<string, GameTimes> | null>()
  const [attempt, setAttempt] = useState(0)
  const titles = [...new Set([...games, ...catalog].map(game => game.title))].slice(0, 20_000)
  const steamIds = Object.fromEntries(games.filter(g => g.platform === 'Steam' && g.externalId)
    .map(g => [g.title, g.externalId]))
  const payload = JSON.stringify({titles, steamIds})
  useEffect(() => {
    let active = true
    setTimes(undefined)
    api<{times: Record<string, GameTimes>}>('/api/times', 'POST', JSON.parse(payload))
      .then(result => { if (active) setTimes(result.times) })
      .catch(() => { if (active) setTimes(null) })
    return () => { active = false }
  }, [payload, attempt])
  return {times, retryTimes: () => setAttempt(value => value + 1)}
}

function ConfirmRemoval({games, close, confirm}: {games: Game[], close: () => void, confirm: () => Promise<void>}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const single = games.length === 1
  return <Modal close={() => { if (!busy) close() }} labelledBy="remove-title">
    <div className="stack">
      <h2 id="remove-title">Remove {single ? 'game' : games.length + ' games'}?</h2>
      <p>{single ? games[0].title + ' · ' + games[0].platform :
        games.slice(0, 4).map(game => game.title).join(', ') + (games.length > 4 ? ' and ' + (games.length - 4) + ' more' : '')}</p>
      <p className="muted">This permanently removes {single ? 'this game' : 'these games'} from your library and tier list, including progress, notes and reviews.
        {games.some(game => game.externalId) && ' Future imports will skip removed games. Your platform account stays unchanged.'}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button className="btn" disabled={busy} onClick={close}>Cancel</button>
        <button className="btn danger push" disabled={busy} onClick={async () => {
          setBusy(true)
          try { await confirm() }
          catch (err) { setError((err as Error).message); setBusy(false) }
        }}>{single ? 'Remove game' : 'Remove games'}</button>
      </div>
    </div>
  </Modal>
}

function App() {
  const [session, setSession] = useState<Session>()
  const [games, setGames] = useState<Game[]>([])
  const [hidden, setHidden] = useState<number[]>([])
  const [failure, setFailure] = useState(false)
  const [page, setPage] = useState<Page>('Library')
  const [dialog, setDialog] = useState<Dialog>()
  const [removing, setRemoving] = useState<Game[]>()
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const user = session?.user
  const {times, retryTimes} = useTimes(games)

  async function openLibrary(next: Session) {
    setSession(undefined)
    const library = next.user ? await api<{games: Game[], hidden: number[]}>('/api/games')
      : {games: guestGames(), hidden: JSON.parse(localStorage.getItem('backlog.guest.hidden') ?? '[]')}
    setGames(library.games)
    setHidden(library.hidden)
    setPage(next.user ? 'Library' : 'Discover')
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

  function navigate(next: Page) {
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
    setNotice(ids.length > 1 ? 'Updated ' + ids.length + ' games' :
      status === 'auto' ? 'Automatic status restored' : games.find(game => game.id === ids[0])?.title + ' · ' + status)
  }

  async function save(data: GameInput, existing?: Game) {
    if (existing) {
      await update(existing, data)
      if (page === 'Discover') setRevision(value => value + 1)
    } else {
      const game = user ? (await api<{game: Game}>('/api/games', 'POST', data)).game
        : resolveStatus({...data, id: crypto.randomUUID(), createdAt: Date.now()})
      replace([game, ...games])
      if (page !== 'Tier list') showLibrary()
    }
    setNotice(existing ? 'Changes saved' : data.title + ' added')
    setDialog(undefined)
  }
  async function remove(selected: Game[]) {
    const ids = new Set(selected.map(game => game.id))
    if (user) {
      if (ids.size === 1) await api('/api/games/' + selected[0].id, 'DELETE')
      else await api('/api/games/delete', 'POST', {ids: [...ids]})
    } else clearGuestRankings(ids)
    const excluded = new Set(hidden)
    for (const game of selected) {
      const id = catalogId(game)
      if (id) excluded.add(id)
    }
    setHidden([...excluded])
    if (!user) localStorage.setItem('backlog.guest.hidden', JSON.stringify([...excluded]))
    replace(games.filter(game => !ids.has(game.id)))
    setRemoving(undefined)
    if (page === 'Discover') setRevision(value => value + 1)
    setDialog(undefined)
    setNotice(ids.size === 1 ? 'Game removed' : ids.size + ' games removed')
  }

  if (failure) return (
    <div className="loading stack"><p>Could not load your library.</p>
      <button className="btn" onClick={() => location.reload()}>Try again</button>
    </div>
  )
  if (!session) return <div className="loading"><img src="/mark.svg" width={44} alt="Loading Backlog"/></div>

  const close = () => setDialog(undefined)
  const open = (next: Dialog) => setDialog(next)
  const add = () => setDialog('add')
  const hasSamples = !user && games.some(game => game.id.startsWith('sample-'))

  return (
    <>
      <div className="sky" data-scene={page === 'Library' || page === 'Discover'}>
        <Landscape/>
        <TopBar user={user} page={page} open={open} navigate={navigate}/>
        {(page === 'Library' || page === 'Discover') && <NowPlaying key={page} games={games}
          discover={page === 'Discover'} times={times ?? {}} featured={catalog.filter(entry => !hidden.includes(entry.appId))}
          open={entry => open('id' in entry ? entry : games.find(g => catalogId(g) === entry.appId) ?? {entry: newGame(entry)})}
          start={game => setStatuses([game.id], 'Playing')} add={add}
          demo={!user && page === 'Discover' ? () => navigate('Library') : undefined}/>}
      </div>
      <main>
        {(page === 'Tier list' || page === 'Statistics') && <h1 className="section-title">{page}</h1>}
        {page === 'Discover' ? <Feed key={revision} guest={!user} games={games} hidden={hidden} times={times ?? {}}
          openLibrary={() => navigate('Library')} edit={open} add={entry => open({entry: newGame(entry)})}/> :
          page === 'Tier list' ? <TierList guest={!user} games={games} add={add} signIn={() => open('account')}/> :
          page === 'Statistics' ? <Stats games={games}/> :
            <Library key={page + revision} games={games} add={add} edit={setDialog} importGames={() => open('import')}
              remove={setRemoving} times={times ?? {}} setStatuses={setStatuses}
              toggleFavorite={game => update(game, {favorite: !game.favorite}).catch(err => setNotice(err.message))} />}
        {hasSamples && page === 'Library' && <button className="clear-samples" onClick={() => open('samples')}>Clear sample games</button>}
      </main>
      {dialog && (
        <Modal close={close} key={typeof dialog === 'string' ? dialog : 'id' in dialog ? dialog.id : 'new'}>
          {dialog === 'account' && <AccountDialog user={user ?? null} onClose={close} openImport={() => open('import')} onChange={next => {
            openLibrary({user: next}).catch(() => setFailure(true))
            if (!next) setNotice('Signed out')
            else setNotice(user ? 'Account updated' : 'Signed in as ' + next.name)
            close()
          }}/>}
          {dialog === 'import' && <ImportDialog guest={!user} signIn={() => setDialog('account')} finish={result => {
            setGames(result.games)
            showLibrary()
            setNotice(result.added + ' added, ' + result.updated + ' updated' + (result.skipped ? ', ' + result.skipped + ' skipped' : ''))
          }}/>}
          {(dialog === 'add' || typeof dialog === 'object') &&
            <GameDialog game={typeof dialog === 'object' && 'id' in dialog ? dialog : undefined}
              initial={typeof dialog === 'object' && 'entry' in dialog ? dialog.entry : undefined}
              times={typeof dialog === 'object' && 'id' in dialog ? times?.[dialog.title] : undefined}
              guest={!user} hidden={hidden} save={save} remove={setRemoving}/>}
          {(dialog === 'time' || dialog === 'random') && <Picker games={games} times={times} retryTimes={retryTimes} timed={dialog === 'time'} edit={setDialog}
            add={add} start={async game => {
              if (game.status !== 'Playing') await update(game, {status: 'Playing', statusMode: 'manual'})
              setNotice('Now playing ' + game.title)
              showLibrary()
            }}/>}
          {dialog === 'samples' && <div className="stack">
            <h2 id="dialog-title">Remove sample games?</h2>
            <p>Your own games will stay. This also removes changes to the samples.</p>
            <button className="btn danger" onClick={() => {
              clearGuestRankings(new Set(games.filter(game => game.id.startsWith('sample-')).map(game => game.id)))
              replace(games.filter(game => !game.id.startsWith('sample-')))
              showLibrary()
            }}>Remove samples</button>
          </div>}
        </Modal>
      )}
      {removing && <ConfirmRemoval games={removing} close={() => setRemoving(undefined)} confirm={() => remove(removing)}/>}
      {notice && <div role="status" className="toast">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><X size={15}/></button></div>}
    </>
  )
}

const publicId = /^\/tier\/([^/]+)\/?$/.exec(location.pathname)?.[1]
createRoot(document.getElementById('root')!).render(publicId ? <PublicTierList id={publicId}/> : <App/>)
