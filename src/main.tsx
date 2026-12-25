import { LazyMotion, MotionConfig } from 'motion/react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import { TopBar } from './TopBar'
import { useBackground } from './Background'
import { useWishlist } from './useWishlist'
import { useNavigation } from './navigation'
import { NowPlaying, Landscape } from './NowPlaying'
import { QuickStart, StarterShelf } from './QuickStart'
import { resolveStatus, type Game, type GameInput, type GameTimes, type PlayPlan, type Status, type User } from '../shared'
import { api } from './api'
import { catalog, catalogId } from '../catalog'
import { guestGames, guestKey, newGame } from './games'
import { Modal } from './ui'
import { clearGuestRankings, PublicTierList, TierList } from './TierList'
import { Feed } from './Feed'
import { Library, Stats } from './Library'
import { PinnedPlan, PlanBar } from './PlayPlan'
import { AccountDialog } from './AccountDialog'
import type { Source } from './Connections'
import { ImportDialog } from './ImportDialog'
import '@fontsource-variable/onest'
import './style.css'

type Session = {user: User | null}
type LibraryData = {games: Game[], hidden: number[], plan: PlayPlan | null, shareId: string | null}
const guestPlanKey = 'backlog.guest.plan'
const GameDialog = lazy(() => import('./GameDialog'))
const Picker = lazy(() => import('./Picker'))
const Wishlist = lazy(() => import('./Wishlist'))

function prunePlan(plan: PlayPlan | null, games: Game[]) {
  if (!plan) return null
  const owned = new Set(games.map(game => game.id))
  const steps = plan.steps.filter(step => owned.has(step.id))
  return steps.length ? {...plan, steps} : null
}

function storeGuestPlan(plan: PlayPlan | null) {
  if (plan) localStorage.setItem(guestPlanKey, JSON.stringify(plan))
  else localStorage.removeItem(guestPlanKey)
}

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
      <p>{single ? games[0].title + ' (' + games[0].platform + ')' :
        games.slice(0, 4).map(game => game.title).join(', ') + (games.length > 4 ? ' and ' + (games.length - 4) + ' more' : '')}</p>
      <p className="muted">This permanently removes {single ? 'this game' : 'these games'} from your library, play plan and tier list, including progress, notes and reviews.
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
  const wishes = useWishlist(session && (session.user?.id ?? null))
  const [plan, setPlan] = useState<PlayPlan | null>(null)
  const [hidden, setHidden] = useState<number[]>([])
  const [failure, setFailure] = useState(false)
  const user = session?.user
  const background = useBackground(user?.id)
  const {page, dialog, open, navigate, onVisibility, publicId, init, libraryQuery} = useNavigation(games, plan, user?.username)
  const [removing, setRemoving] = useState<Game[]>()
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [guide, setGuide] = useState(false)
  const {times, retryTimes} = useTimes(games)

  async function openLibrary(next: Session, reset = false) {
    setSession(undefined)
    const library = next.user ? await api<LibraryData>('/api/games') : {
      games: guestGames(),
      shareId: null,
      hidden: JSON.parse(localStorage.getItem('backlog.guest.hidden') ?? '[]'),
      plan: JSON.parse(localStorage.getItem(guestPlanKey) ?? 'null'),
    }
    setPlan(prunePlan(library.plan, library.games))
    setGames(library.games)
    setHidden(library.hidden)
    let intro = false
    if (next.user && !library.games.length) {
      try { intro = !localStorage.getItem('backlog.guide.' + next.user.id) }
      catch { intro = true }
    }
    setGuide(intro)
    init(next.user ? 'Library' : 'Discover', library.shareId, reset, next.user?.username)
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
    navigate('Library', true)
    setRevision(value => value + 1)
  }

  function disconnect(source: Source, removed: boolean) {
    const attached = (game: Game) => game.platform === source && game.externalId && !game.detached
    if (!removed) {
      setGames(current => current.map(game => attached(game) ? {...game, detached: true} : game))
      return
    }
    forgetGames(games.filter(attached))
  }

  async function addGame(data: GameInput) {
    const game = user ? (await api<{game: Game}>('/api/games', 'POST', data)).game
      : resolveStatus({...data, id: crypto.randomUUID(), createdAt: Date.now()})
    if (game.status === 'Playing') setGuide(false)
    replace([game, ...games])
    wishes.acquired([game])
  }

  async function savePlan(next: PlayPlan | null) {
    if (user) await api('/api/plan', next ? 'PUT' : 'DELETE', next ?? undefined)
    else storeGuestPlan(next)
    setPlan(next)
    if (next) navigate('Library')
    else open()
    setNotice(next ? 'Play plan pinned' : 'Play plan unpinned')
  }

  async function startPlaying(game: Game) {
    if (game.status !== 'Playing') await update(game, {status: 'Playing', statusMode: 'manual'})
    setNotice('Now playing ' + game.title)
    showLibrary()
  }

  function replace(next: Game[]) {
    if (!user) localStorage.setItem(guestKey, JSON.stringify(next))
    if (plan && next.length < games.length) {
      const pruned = prunePlan(plan, next)
      if (!user) storeGuestPlan(pruned)
      setPlan(pruned)
    }
    setGames(next)
  }
  async function update(game: Game, changes: Partial<GameInput>) {
    const saved = user
      ? (await api<{game: Game}>('/api/games/' + game.id, 'PATCH', changes)).game
      : resolveStatus({...game, ...changes})
    const apply = (items: Game[]) => items.map(item => item.id === game.id ? saved : item)
    if (user) setGames(apply)
    else replace(apply(games))
    if (changes.status === 'Playing') setGuide(false)
    if (changes.title || changes.platform) wishes.acquired([saved])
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
    if (status === 'Playing' && showGuide) dismissGuide()
    setNotice(ids.length > 1 ? 'Updated ' + ids.length + ' games' :
      status === 'auto' ? 'Automatic status restored' : games.find(game => game.id === ids[0])?.title + ' moved to ' + status)
  }

  async function save(data: GameInput, existing?: Game) {
    if (existing) {
      await update(existing, data)
      if (page === 'Discover') setRevision(value => value + 1)
    } else {
      await addGame(data)
      if (page !== 'Tier list') showLibrary()
    }
    setNotice(existing ? 'Changes saved' : data.title + ' added')
    if (existing || page === 'Tier list') open()
  }
  async function remove(selected: Game[]) {
    const ids = new Set(selected.map(game => game.id))
    if (user) {
      if (ids.size === 1) await api('/api/games/' + selected[0].id, 'DELETE')
      else await api('/api/games/delete', 'POST', {ids: [...ids]})
    } else clearGuestRankings(ids)
    forgetGames(selected)
    setRemoving(undefined)
    if (dialog) open()
    setNotice(ids.size === 1 ? 'Game removed' : ids.size + ' games removed')
  }

  function forgetGames(selected: Game[]) {
    const ids = new Set(selected.map(game => game.id))
    const excluded = new Set(hidden)
    for (const game of selected) {
      const id = catalogId(game)
      if (id) excluded.add(id)
    }
    setHidden([...excluded])
    if (!user) localStorage.setItem('backlog.guest.hidden', JSON.stringify([...excluded]))
    replace(games.filter(game => !ids.has(game.id)))
    if (user?.avatar && selected.some(game => game.cover === user.avatar)) {
      api<Session>('/api/session').then(setSession).catch(() => setNotice('Could not refresh your avatar.'))
    }
    if (page === 'Discover') setRevision(value => value + 1)
  }

  if (failure) return (
    <div className="loading stack"><p>Could not load your library.</p>
      <button className="btn" onClick={() => location.reload()}>Try again</button>
    </div>
  )
  if (!session) return <div className="loading"><img src="/mark.svg" width={44} alt="Loading Backlog"/></div>

  if (publicId) return <PublicTierList id={publicId}/>
  const close = () => open()
  const add = () => open('add')
  const hasSamples = !user && games.some(game => game.id.startsWith('sample-'))
  const showScene = page === 'Library' || page === 'Discover'
  const showGuide = user && page === 'Library' && (guide || libraryQuery.params.get('guide') === '1')

  function dismissGuide() {
    setGuide(false)
    if (libraryQuery.params.has('guide')) libraryQuery.update({guide: ''})
    if (user && !games.length) {
      try { localStorage.setItem('backlog.guide.' + user.id, 'done') }
      catch { setNotice('Intro skipped for this session') }
    }
  }

  return (
    <>
      <div className="sky" data-plain={!background.url} data-library={page === 'Library'} data-scene={showScene}>
        <Landscape url={background.url} isDusk={background.isDusk}/>
        <TopBar user={user} page={page} open={open} navigate={navigate} showPickers={!showGuide}/>
        {showScene && background.control}
        {showGuide ? <QuickStart games={games} dismiss={dismissGuide}
          open={panel => {
            if (games.length) dismissGuide()
            open(panel)
          }}
          navigate={next => { dismissGuide(); navigate(next) }}/> :
          showScene && <NowPlaying key={page} games={games}
            discover={page === 'Discover'} times={times ?? {}} featured={catalog.filter(entry => !hidden.includes(entry.appId))}
            open={entry => open('id' in entry ? entry : games.find(g => catalogId(g) === entry.appId) ?? {entry: newGame(entry)})}
            start={game => setStatuses([game.id], 'Playing')} add={add}
            demo={!user && page === 'Discover' ? () => navigate('Library') : undefined}/>}
      </div>
      <main key={page}>
        {(page === 'Tier list' || page === 'Statistics') && <h1 className="section-title">{page}</h1>}
        {page === 'Library' && plan && <PlanBar plan={plan} games={games} open={() => open('plan')}/>}
        {page === 'Discover' ? <Feed key={revision} guest={!user} games={games} hidden={hidden} times={times ?? {}}
          openLibrary={() => navigate('Library')} edit={open} add={entry => open({entry: newGame(entry)})}/> :
          page === 'Wishlist' ? <Suspense fallback={<p className="muted">Loading wishlist…</p>}>
            {wishes.failed ? <div className="row">
              <p role="alert">Could not load your wishlist.</p>
              <button className="link" onClick={wishes.retry}>Try again</button>
            </div> : wishes.loading ? <p role="status">Loading wishlist…</p> :
            <Wishlist games={games} hidden={hidden} wishlist={wishes.items} change={wishes.change} acquire={async wish => {
              const entry = catalog.find(item => item.appId === wish.appId)
              await addGame(newGame(entry ?? wish))
              setNotice(wish.title + ' moved to your library')
            }}/>}
          </Suspense> :
          page === 'Tier list' ? <TierList onVisibility={onVisibility} guest={!user} games={games} add={add} signIn={() => open('account')}/> :
          page === 'Statistics' ? <Stats games={games}/> :
          showGuide && !games.length ? <StarterShelf hidden={hidden} add={entry => entry ? open({entry: newGame(entry)}) : add()}
            wishlist={() => navigate('Wishlist')}/> :
            <Library key={page + revision} query={libraryQuery} games={games} add={add} edit={open} importGames={() => open('import')}
              remove={setRemoving} times={times ?? {}} setStatuses={setStatuses}
              toggleFavorite={game => update(game, {favorite: !game.favorite}).catch(err => setNotice(err.message))} />}
        {hasSamples && page === 'Library' && <button className="clear-samples" onClick={() => open('samples')}>Clear sample games</button>}
      </main>
      {dialog && (
        <Modal close={close} key={typeof dialog === 'string' ? dialog : 'id' in dialog ? dialog.id : 'new'}>
          {dialog === 'account' && <AccountDialog games={games} onDisconnect={disconnect} user={user ?? null}
            quickStart={() => { navigate('Library'); libraryQuery.update({guide: '1'}) }}
            onAvatar={avatar => { if (user) setSession({user: {...user, avatar}}) }} openImport={() => open('import')} onChange={next => {
            openLibrary({user: next}, true).catch(() => setFailure(true))
            if (!next) setNotice('Signed out')
            else setNotice(user ? 'Account updated' : 'Signed in as ' + next.name)
          }}/>}
          {(dialog === 'import' || dialog === 'playstation') && <ImportDialog games={games} onDisconnect={disconnect}
            initialPlatform={dialog === 'playstation' ? 'PSN' : 'Steam'} guest={!user} signIn={() => open('account')} finish={result => {
            setGames(result.games)
            if (result.games.some(game => game.status === 'Playing')) setGuide(false)
            wishes.acquired(result.games)
            showLibrary()
            setNotice(result.added + ' added, ' + result.updated + ' updated' + (result.skipped ? ', ' + result.skipped + ' skipped' : ''))
          }}/>}
          {(dialog === 'add' || typeof dialog === 'object') &&
            <Suspense fallback={<p className="muted">Loading game…</p>}>
              <GameDialog game={typeof dialog === 'object' && 'id' in dialog ? dialog : undefined}
                initial={typeof dialog === 'object' && 'entry' in dialog ? dialog.entry : undefined}
                times={times ?? {}}
                guest={!user} hidden={hidden} save={save} remove={setRemoving} update={update} close={close}
                games={games} wishlist={wishes.items} changeWish={wishes.change}/>
            </Suspense>}
          {(dialog === 'time' || dialog === 'random') &&
            <Suspense fallback={<p className="muted">Loading games…</p>}>
              <Picker games={games} times={times} retryTimes={retryTimes} timed={dialog === 'time'}
                edit={open} add={add} start={startPlaying} plan={plan} pin={savePlan}/>
            </Suspense>}
          {dialog === 'plan' && plan && <PinnedPlan games={games} plan={plan} times={times} edit={open}
            start={async selected => {
              await setStatuses(selected.map(game => game.id), 'Playing')
              setNotice(selected.length === 1 ? 'Now playing ' + selected[0].title : 'Started ' + selected.length + ' games')
            }} change={() => open('time')} unpin={() => savePlan(null)}/>}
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

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user" transition={{type: 'spring', stiffness: 490, damping: 38, mass: 0.75}}>
    <LazyMotion features={() => import('./motion').then(module => module.default)} strict>
      <App/>
    </LazyMotion>
  </MotionConfig>
)
