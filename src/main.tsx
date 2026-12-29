import { Skeleton } from './Skeleton'
import { LazyMotion, MotionConfig } from 'motion/react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import { MobileMenu, MobileNav, TopBar, type Page } from './TopBar'
import { useBackground } from './Background'
import { useWishlist } from './useWishlist'
import { useStoreRegions } from './useStoreRegions'
import { useLists } from './useLists'
import { useProgress } from './useProgress'
import { useNavigation } from './navigation'
import { NowPlaying, Landscape } from './NowPlaying'
import { QuickStart, StarterShelf } from './QuickStart'
import { applyGameChanges, changeGameVisibility, prunePlan, resolveStatus, type CatalogGame, type Game, type GameChanges, type GameInput, type GameTimes, type PlayPlan, type Status, type SyncStatus, type User } from '../shared'
import { api } from './api'
import { trackEdit } from '../activity'
import { catalog, catalogId } from '../catalog'
import type { GameList } from '../lists'
import { sameGame } from '../wishlist'
import { guestGames, guestKey, newGame } from './games'
import { Modal } from './ui'
import { clearGuestRankings } from './guestTiers'
import { nextPlannedGame, PinnedPlan, PlanBar } from './PlayPlan'
import type { Source } from './Connections'
import '@fontsource-variable/onest'
import './style.css'
import './mobile.css'

type Session = {user: User | null}
type LibraryData = {games: Game[], hidden: number[], plan: PlayPlan | null, shareId: string | null, lists: GameList[], sync: SyncStatus}
type GameMetadata = {times: Record<string, GameTimes>, tags?: Record<string, string[]>}
const guestPlanKey = 'backlog.guest.plan'
const pages = {
  Discover: () => import('./Feed'),
  Profile: () => import('./Profile'),
  Library: () => import('./Library'),
  Statistics: () => import('./Statistics'),
  Wishlist: () => import('./Wishlist'),
  'Tier list': () => import('./TierList'),
}

function preload(page: Page) {
  void pages[page]().catch(() => {})
}

const Feed = lazy(pages.Discover)
const Profile = lazy(pages.Profile)
const Library = lazy(pages.Library)
const Statistics = lazy(pages.Statistics)
const PublicYear = lazy(() => import('./YearRecap').then(module => ({default: module.PublicYear})))
const Wishlist = lazy(pages.Wishlist)
const PublicTierList = lazy(() => pages['Tier list']().then(module => ({default: module.PublicTierList})))
const TierList = lazy(() => pages['Tier list']().then(module => ({default: module.TierList})))
const AccountDialog = lazy(() => import('./AccountDialog'))
const ImportDialog = lazy(() => import('./ImportDialog'))
const HiddenGames = lazy(() => import('./HiddenGames'))
const GameDialog = lazy(() => import('./GameDialog'))
const ListDialog = lazy(() => import('./ListDialog'))
const Picker = lazy(() => import('./Picker'))

function storeGuestPlan(plan: PlayPlan | null) {
  if (plan) localStorage.setItem(guestPlanKey, JSON.stringify(plan))
  else localStorage.removeItem(guestPlanKey)
}

function useTimes(games: Game[], enabled: boolean) {
  const [data, setData] = useState<GameMetadata | null>()
  const [attempt, setAttempt] = useState(0)
  const previous = useRef<{ids: Map<string, string>, data: GameMetadata}>(null)
  const payload = useMemo(() => {
    const titles = [...new Set([...games, ...catalog].map(game => game.title))].slice(0, 20_000)
    const steamIds = new Map<string, string>()
    for (const game of games) {
      if (game.platform === 'Steam' && game.externalId) steamIds.set(game.title, game.externalId)
    }
    return JSON.stringify(titles.map(title => [title, steamIds.get(title) ?? '']))
  }, [games])
  useEffect(() => {
    if (!enabled) {
      previous.current = null
      setData(undefined)
      return
    }
    let active = true
    const ids = new Map<string, string>(JSON.parse(payload))
    const cached = previous.current
    const times: Record<string, GameTimes> = Object.create(null)
    const tags: Record<string, string[]> = Object.create(null)
    const titles: string[] = []
    const steamIds: Record<string, string> = Object.create(null)
    for (const [title, id] of ids) {
      if (cached && cached.ids.get(title) === id) {
        if (cached.data.times[title]) times[title] = cached.data.times[title]
        if (cached.data.tags?.[title]) tags[title] = cached.data.tags[title]
      } else {
        titles.push(title)
        if (id) steamIds[title] = id
      }
    }
    async function load() {
      if (titles.length) {
        const result = await api<GameMetadata>('/api/times', 'POST', {titles, steamIds})
        if (!active) return
        Object.assign(times, result.times)
        Object.assign(tags, result.tags)
      }
      const data = {times, tags}
      previous.current = {ids, data}
      setData(data)
    }
    load().catch(() => { if (active) setData(null) })
    return () => { active = false }
  }, [payload, attempt, enabled])
  return {times: data && data.times, tags: data?.tags, retryTimes: () => setAttempt(value => value + 1)}
}

function App() {
  const [session, setSession] = useState<Session>()
  const libraryVersion = useRef(0)
  const version = libraryVersion.current
  const [allGames, setGames] = useState<Game[]>([])
  const games = useMemo(() => allGames.filter(game => !game.hidden), [allGames])
  const hiddenGames = useMemo(() => allGames.filter(game => game.hidden), [allGames])
  const [savedPlan, setPlan] = useState<PlayPlan | null>(null)
  const plan = useMemo(() => prunePlan(savedPlan, games), [savedPlan, games])
  const [removedIds, setRemovedIds] = useState<number[]>([])
  const hidden = useMemo(() => [...removedIds, ...hiddenGames.map(catalogId).filter(id => id !== undefined)], [removedIds, hiddenGames])
  const featured = useMemo(() => {
    const excluded = new Set(hidden)
    for (const game of games) {
      if (game.status === 'Backlog' || game.status === 'Paused') continue
      const id = catalogId(game)
      if (id) excluded.add(id)
    }
    return catalog.filter(entry => !excluded.has(entry.appId))
  }, [games, hidden])
  const [failure, setFailure] = useState(false)
  const user = session?.user
  const {page, profileName, dialog, open, navigate, onVisibility, publicId, init, libraryQuery, confirmDismiss} = useNavigation(games, plan, user?.username)
  const [notice, setNotice] = useState<string | {text: string, undo: Game[]}>('')
  const background = useBackground(page === 'Profile' ? undefined : user?.id, setNotice)
  const progress = useProgress(setGames, setNotice)
  const [revision, setRevision] = useState(0)
  const [playingId, setPlayingId] = useState<string>()
  const [guide, setGuide] = useState(false)
  const owner = session && (session.user?.id ?? null)
  const wishes = useWishlist(owner, page === 'Wishlist' || dialog === 'add' || typeof dialog === 'object')
  const regions = useStoreRegions(owner, page === 'Wishlist' || (dialog === 'account' && !!user))
  const {times, tags, retryTimes} = useTimes(games, !!session && !publicId)
  const lists = useLists(games, times, tags, libraryQuery, !user)

  async function openLibrary(next: Session, reset = false, initial?: LibraryData) {
    const request = ++libraryVersion.current
    setSession(undefined)
    progress.load()
    const library = next.user ? initial ?? await api<LibraryData>('/api/games') : {
      games: guestGames(),
      lists: undefined,
      sync: undefined,
      shareId: null,
      hidden: JSON.parse(localStorage.getItem('backlog.guest.hidden') ?? '[]'),
      plan: JSON.parse(localStorage.getItem(guestPlanKey) ?? 'null'),
    }
    if (request !== libraryVersion.current) return
    lists.load(next.user ? library.lists ?? [] : undefined)
    progress.load(library.sync)
    setPlan(library.plan)
    setGames(library.games)
    setRemovedIds(library.hidden)
    setNotice('')
    let intro = false
    if (next.user && !library.games.length) {
      try { intro = !localStorage.getItem('backlog.guide.' + next.user.id) }
      catch { intro = true }
    }
    setGuide(intro)
    const landing = !next.user ? 'Discover' : location.pathname === '/profile' ? 'Profile' : 'Library'
    init(landing, library.shareId, reset, next.user?.username)
    setSession(next)
  }

  useEffect(() => {
    const [, route, handle] = location.pathname.split('/')
    if (route) preload(page)
    const tier = route === 'tier-list' && handle ? '?tier=' + encodeURIComponent(handle.toLowerCase()) : ''
    api<Session & {library?: LibraryData}>('/api/bootstrap' + tier).then(({user, library}) => {
      if (tier && !user) return setSession({user: null})
      return openLibrary({user}, false, library)
    }).catch(() => setFailure(true))
  }, [])

  useEffect(() => {
    if (!session || !savedPlan) return
    const next = session.user ? plan : prunePlan(savedPlan, allGames, true)
    if (next === savedPlan) return
    setPlan(next)
    if (!session.user) storeGuestPlan(next)
  }, [plan, savedPlan, session, allGames])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), typeof notice === 'string' ? 3400 : 6500)
    return () => clearTimeout(timer)
  }, [notice])

  function showLibrary() {
    navigate('Library', true)
    setRevision(value => value + 1)
  }

  function disconnect(source: Source, removed: boolean) {
    if (version !== libraryVersion.current) return
    progress.disconnect(source)
    const attached = (game: Game) => game.platform === source && game.externalId && !game.detached
    if (!removed) {
      setGames(current => current.map(game => attached(game) ? {...game, detached: true} : game))
      return
    }
    forgetGames(allGames.filter(attached))
  }

  function checkDuplicate(data: GameInput, id?: string) {
    const copy = allGames.find(game => game.id !== id && game.platform === data.platform && sameGame(game, data))
    if (copy?.hidden) throw new Error('Restore this game from Archive first.')
    if (copy) throw new Error('This game is already in your library on ' + data.platform + '.')
  }

  async function addGame(data: GameInput, listId?: string) {
    checkDuplicate(data)
    const saved = user ? await api<{game: Game, lists?: GameList[]}>('/api/games', 'POST', {...data, listId}) : undefined
    const game = saved?.game ?? trackEdit(resolveStatus({...data, id: crypto.randomUUID(), createdAt: Date.now()}))
    if (version !== libraryVersion.current) return
    if (listId) lists.added(listId, game.id, saved?.lists)
    if (game.status === 'Playing') setGuide(false)
    if (user) setGames(current => [game, ...current])
    else replace([game, ...allGames])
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
    setPlayingId(game.id)
    setNotice('Now playing ' + game.title)
    showLibrary()
  }

  function replace(next: Game[]) {
    if (!user) localStorage.setItem(guestKey, JSON.stringify(next))
    setGames(next)
  }
  async function update(game: Game, changes: GameChanges) {
    if (changes.title || changes.platform) checkDuplicate({...game, ...changes}, game.id)
    const saved = user
      ? (await api<{game: Game}>('/api/games/' + game.id, 'PATCH', changes)).game
      : applyGameChanges(game, changes)
    if (version !== libraryVersion.current) return
    const apply = (items: Game[]) => items.map(item => item.id === game.id ? saved : item)
    if (user) setGames(apply)
    else replace(apply(allGames))
    if (changes.status === 'Playing') setGuide(false)
    if (changes.title || changes.platform) wishes.acquired([saved])
  }
  async function setStatuses(ids: string[], status: Status | 'auto') {
    if (user) {
      const result = await api<{games: Game[]}>('/api/games/status', 'POST', {ids, status})
      if (version !== libraryVersion.current) return
      setGames(result.games)
    } else {
      const selected = new Set(ids)
      replace(allGames.map(game => {
        if (!selected.has(game.id)) return game
        return applyGameChanges(game, status === 'auto' ? {statusMode: 'auto'} : {statusMode: 'manual', status})
      }))
    }
    if (status === 'Playing' && showGuide) dismissGuide()
    setNotice(ids.length > 1 ? 'Updated ' + ids.length + ' games' :
      status === 'auto' ? 'Automatic status restored' : games.find(game => game.id === ids[0])?.title + ' moved to ' + status)
  }

  async function save(data: GameInput, listId?: string) {
    await addGame(data, listId)
    if (version !== libraryVersion.current) return
    if (page === 'Tier list') open()
    else {
      showLibrary()
      if (listId) lists.select(listId)
    }
    setNotice(data.title + ' added')
  }

  function saved() {
    if (version !== libraryVersion.current) return
    if (page === 'Discover') setRevision(value => value + 1)
    setNotice('Changes saved')
    open()
  }

  async function hideGame(game: Game, changes?: GameChanges) {
    if (changes) await update(game, changes)
    await changeVisibility([game], true)
  }

  async function changeVisibility(selected: Game[], hide: boolean) {
    const ids = new Set(selected.map(game => game.id))
    const apply = (items: Game[]) => items.map(game => ids.has(game.id) ? changeGameVisibility(game, hide) : game)
    if (user) {
      const {plan, avatar} = await api<{plan: PlayPlan | null, avatar: string | null}>(
        '/api/games/visibility', 'POST', {ids: [...ids], hidden: hide, archived: hide})
      if (version !== libraryVersion.current) return
      setGames(apply)
      setPlan(plan)
      if (user.avatar !== avatar) setSession({user: {...user, avatar}})
    } else replace(apply(guestGames()))
    if (page === 'Discover' || page === 'Tier list') setRevision(value => value + 1)
    if (dialog && dialog !== 'hidden') open()
    const subject = selected.length === 1 ? selected[0].title : selected.length + ' games'
    setNotice(hide ? {text: subject + ' archived', undo: selected} : subject + ' restored')
  }

  async function remove(game: Game) {
    if (user) await api('/api/games/' + game.id, 'DELETE')
    else clearGuestRankings(new Set([game.id]))
    forgetGames([game])
    setNotice('Game deleted')
  }

  function forgetGames(selected: Game[]) {
    const ids = new Set(selected.map(game => game.id))
    lists.forget(ids)
    const excluded = new Set(removedIds)
    for (const game of selected) {
      const id = catalogId(game)
      if (id) excluded.add(id)
    }
    setRemovedIds([...excluded])
    if (!user) localStorage.setItem('backlog.guest.hidden', JSON.stringify([...excluded]))
    replace(allGames.filter(game => !ids.has(game.id)))
    if (page === 'Discover') setRevision(value => value + 1)
    if (user?.avatar && selected.some(game => game.cover === user.avatar)) {
      api<Session>('/api/session').then(setSession).catch(() => setNotice('Could not refresh your avatar.'))
    }
  }

  if (failure) return (
    <div className="startup stack"><p>Could not load your library.</p>
      <button className="btn" onClick={() => location.reload()}>Try again</button>
    </div>
  )
  if (!session) return <main className="startup"><Skeleton view={page}/></main>

  if (publicId) return <Suspense fallback={<main><Skeleton view="Tier list"/></main>}><PublicTierList id={publicId}/></Suspense>
  const profile = profileName ?? user?.username
  const addingToTier = page === 'Tier list' && dialog === 'add'
  const close = () => open()
  const add = () => open('add')
  const openGame = (entry: Game | CatalogGame) =>
    open('id' in entry ? entry : games.find(game => catalogId(game) === entry.appId) ?? {entry: newGame(entry)})
  const hide = (selected: Game[]) => changeVisibility(selected, true)
  const restore = (game: Game) => changeVisibility([game], false)
  const showHidden = () => open('hidden')
  const hasSamples = !user && allGames.some(game => game.id.startsWith('sample-'))
  const showScene = (page === 'Library' && libraryQuery.shelves) || page === 'Discover'
  const upNext = plan ? nextPlannedGame(plan, games) : undefined
  const featuredGame = games.some(game => game.status === 'Playing') ? undefined : upNext ?? games.find(game => game.status === 'Backlog')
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
        {page !== 'Profile' && <Landscape url={background.url}/>}
        <div className="sky-header">
          <TopBar preload={preload} user={user} page={page} open={open} navigate={navigate} showPickers={!showGuide}/>
          {showScene && background.control}
        </div>
        {showGuide ? <QuickStart games={games} dismiss={dismissGuide}
          open={panel => {
            if (games.length) dismissGuide()
            open(panel)
          }}
          navigate={next => { dismissGuide(); navigate(next) }}/> :
          showScene && <NowPlaying key={page} games={games}
            discover={page === 'Discover'} times={times ?? {}} featured={featured}
            upNext={upNext} playingId={playingId} selectPlaying={setPlayingId}
            open={openGame}
            start={startPlaying} add={add}
            demo={hasSamples && page === 'Discover' ? () => navigate('Library') : undefined}/>}
      </div>
      <main key={page}>
        {page === 'Tier list' && <h1 className="section-title">{page}</h1>}
        {page === 'Library' && plan && <PlanBar plan={plan} games={games} open={() => open('plan')}/>}
        {page === 'Profile' ? <Suspense fallback={<Skeleton view={page}/>}>
          {profile ? <Profile key={profile} username={profile}
            user={user} games={games} account={() => open('account')} refresh={async () => {
              const session = await api<Session>('/api/session')
              if (version === libraryVersion.current) setSession(session)
            }}/> :
            <div className="empty stack"><h2>Your profile</h2>
              <button className="btn primary" onClick={() => open('account')}>Sign in to view your profile</button>
            </div>}
        </Suspense> : page === 'Discover' ? <Suspense fallback={<Skeleton view={page}/>}>
          <Feed key={revision} guest={!user} games={games} hidden={hidden} times={times ?? {}}
            openLibrary={() => navigate('Library')} open={openGame}/>
        </Suspense> :
          page === 'Wishlist' ? <Suspense fallback={<Skeleton view={page}/>}>
            {wishes.failed ? <div className="row">
              <p role="alert">Could not load your wishlist.</p>
              <button className="link" onClick={wishes.retry}>Try again</button>
            </div> : wishes.loading ? <Skeleton view={page}/> :
            <Wishlist games={allGames} hidden={hidden} regions={regions} wishlist={wishes.items} change={wishes.change} edit={open} acquire={async (wish, platform) => {
              const entry = catalog.find(item => item.appId === wish.appId)
              await addGame(newGame(entry ?? wish, platform))
              setNotice(wish.title + ' moved to your library')
            }}/>}
          </Suspense> :
          page === 'Tier list' ? <Suspense fallback={<Skeleton view={page}/>}>
            <TierList key={revision} onVisibility={onVisibility} guest={!user} games={allGames}
              adding={addingToTier} setAdding={adding => open(adding ? 'add' : undefined)} signIn={() => open('account')}/>
          </Suspense> :
          page === 'Statistics' ? <Suspense fallback={<Skeleton view={page}/>}>
            <Statistics games={games} times={times ?? {}} edit={open} query={libraryQuery}
              guest={!user} signIn={() => open('account')} update={update}
              view={filters => { navigate('Library'); libraryQuery.update(filters) }}/>
          </Suspense> :
          showGuide && !games.length ? <StarterShelf hidden={hidden} add={entry => entry ? open({entry: newGame(entry)}) : add()}
            wishlist={() => navigate('Wishlist')}/> :
            <Suspense fallback={<Skeleton view={page}/>}>
              <Library featured={featuredGame} key={page + revision} query={libraryQuery} games={games} lists={lists} add={add} edit={open} importGames={() => open('import')}
                progress={progress.control}
                hide={hide} showHidden={showHidden} cleanUp={allGames.some(game => game.externalId) ? () => open('cleanup') : undefined}
                hiddenCount={hiddenGames.length} times={times ?? {}} setStatuses={setStatuses}
                toggleFavorite={game => update(game, {favorite: !game.favorite}).catch(err => setNotice(err.message))} />
            </Suspense>}
        {hasSamples && page === 'Library' && <button className="clear-samples" onClick={() => open('samples')}>Clear sample games</button>}
      </main>
      <MobileNav preload={preload} page={page} navigate={navigate} open={open}/>
      {dialog && !addingToTier && (
        <Modal close={() => (confirmDismiss.current ?? close)()} key={typeof dialog === 'string' ? dialog : 'id' in dialog ? dialog.id : 'new'}>
          {dialog === 'menu' && <MobileMenu user={user} navigate={navigate} open={open} hasPlan={!!plan}/>}
          <Suspense fallback={<Skeleton/>}>
            {dialog === 'account' && <AccountDialog games={allGames} onDisconnect={disconnect} user={user ?? null} regions={regions}
              quickStart={() => { navigate('Library'); libraryQuery.update({guide: '1'}) }}
              onAvatar={avatar => { if (user) setSession({user: {...user, avatar}}) }}
              openImport={() => open('import')} onChange={next => {
                openLibrary({user: next}, true).catch(() => setFailure(true))
                if (!next) setNotice('Signed out')
                else setNotice(user ? 'Account updated' : 'Signed in as ' + next.name)
              }}/>}
            {(dialog === 'import' || dialog === 'playstation') && <ImportDialog games={allGames} onDisconnect={disconnect}
              initialPlatform={dialog === 'playstation' ? 'PSN' : 'Steam'} guest={!user} signIn={() => open('account')} finish={(result, active) => {
                if (version !== libraryVersion.current) return
                progress.load(result.sync)
                setGames(result.games)
                if (result.games.length) setGuide(false)
                wishes.acquired(result.games)
                if (active) showLibrary()
                setNotice(result.added + ' added, ' + result.updated + ' updated'
                  + (result.archived ? ', ' + result.archived + ' archived' : '') + (result.skipped ? ', ' + result.skipped + ' skipped' : ''))
              }}/>}
            {(dialog === 'hidden' || dialog === 'cleanup') && <HiddenGames cleanUp={dialog === 'cleanup'} games={allGames} restore={restore} remove={remove}
              archive={hide}/>}
            {(dialog === 'add' || typeof dialog === 'object') &&
              <GameDialog start={startPlaying}
                game={typeof dialog === 'object' && 'id' in dialog ? dialog : undefined}
                initial={typeof dialog === 'object' && 'entry' in dialog ? dialog.entry : undefined}
                times={times ?? {}} confirmDismiss={confirmDismiss}
                guest={!user} hidden={hidden} save={save} saved={saved} edit={open} hide={hideGame} update={update} close={open}
                hiddenGames={hiddenGames} showHidden={showHidden} restore={restore}
                games={allGames} lists={lists} wishlist={wishes.items} changeWish={wishes.change}/>}
            {(dialog === 'time' || dialog === 'random') &&
              <Picker games={games} lists={lists.views} initialList={lists.active?.list.id} times={times} retryTimes={retryTimes} timed={dialog === 'time'}
                edit={open} add={add} start={startPlaying} plan={plan} pin={savePlan}/>}
          </Suspense>
          {dialog === 'plan' && plan && <PinnedPlan games={games} plan={plan} times={times} edit={open}
            finish={game => setStatuses([game.id], 'Beaten')}
            start={async selected => {
              await setStatuses(selected.map(game => game.id), 'Playing')
              setNotice(selected.length === 1 ? 'Now playing ' + selected[0].title : 'Started ' + selected.length + ' games')
            }} change={() => open('time')} unpin={() => savePlan(null)}/>}
          {dialog === 'samples' && <div className="stack">
            <h2 id="dialog-title">Remove sample games?</h2>
            <p>Your own games will stay. This also removes changes to the samples.</p>
            <button className="btn danger" onClick={() => {
              const ids = new Set(allGames.filter(game => game.id.startsWith('sample-')).map(game => game.id))
              clearGuestRankings(ids)
              lists.forget(ids)
              replace(allGames.filter(game => !game.id.startsWith('sample-')))
              showLibrary()
            }}>Remove samples</button>
          </div>}
        </Modal>
      )}
      {lists.panel && <Suspense fallback={<Modal close={() => lists.open(undefined)}><Skeleton/></Modal>}>
        <ListDialog lists={lists} panel={lists.panel} notify={setNotice}/>
      </Suspense>}
      {notice && <div role="status" className="toast">
        <span>{typeof notice === 'string' ? notice : notice.text}</span>
        {typeof notice !== 'string' && <button className="link" onClick={() => {
          setNotice('')
          changeVisibility(notice.undo, false).catch(error => setNotice(error.message))
        }}>Undo</button>}
        <button aria-label="Dismiss" onClick={() => setNotice('')}><X size={15}/></button>
      </div>}
    </>
  )
}

const yearLink = /^\/year\/([^/]+)\/?$/.exec(location.pathname)
createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user" transition={{type: 'spring', stiffness: 490, damping: 38, mass: 0.75}}>
    <LazyMotion features={() => import('./motion').then(module => module.default)} strict>
      {yearLink ? <Suspense fallback={<main className="startup"><Skeleton view="Statistics"/></main>}>
        <PublicYear id={yearLink[1]}/>
      </Suspense> : <App/>}
    </LazyMotion>
  </MotionConfig>
)
