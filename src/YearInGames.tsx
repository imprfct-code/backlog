import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, Check, CirclePlus, Copy, Crown, ExternalLink, Link2, Minus, Pencil, Plus, Share2, Target, Trophy } from 'lucide-react'
import type { Game, GameChanges } from '../shared'
import { gameOfYear, privateYear, yearGames, type YearGame, type YearSettings } from '../year'
import { api } from './api'
import { Dropdown } from './Dropdown'
import { matchesTitle } from './games'
import { Skeleton } from './Skeleton'
import { Cover, Modal } from './ui'
import { ChallengeBanner, months, YearRecap } from './YearRecap'

export type YearProps = {
  games: Game[]
  guest: boolean
  signIn: () => void
  update: (game: Game, changes: GameChanges) => Promise<void>
}

type Props = YearProps & {year: number, monthCount: number, period: ReactNode, openChallenge?: () => void}

function GoalForm({goal, busy, upcoming, shared, save, cancel}: {
  goal: number | null, busy: boolean, upcoming: boolean, shared: boolean,
  save: (goal: number | null) => void, cancel: () => void
}) {
  const [count, setCount] = useState(String(goal ?? 12))
  const value = Number(count)
  function step(by: number) {
    setCount(String(Math.max(1, Math.min(9999, Math.round(value) + by))))
  }

  return <form className="stack challenge-form" onSubmit={event => {
    event.preventDefault()
    save(value)
  }}>
    <div className="row challenge-amount">
      {upcoming ? 'I’ll finish' : 'Games to finish'}
      <div className="row challenge-stepper">
        <button type="button" aria-label="One fewer game" disabled={busy || value <= 1} onClick={() => step(-1)}><Minus size={18}/></button>
        <input aria-label="Games to finish" type="number" inputMode="numeric" min={1} max={9999} required disabled={busy}
          value={count} onChange={event => setCount(event.target.value)} onFocus={event => event.target.select()}/>
        <button type="button" aria-label="One more game" disabled={busy || value >= 9999} onClick={() => step(1)}><Plus size={18}/></button>
      </div>
      {upcoming && (value === 1 ? 'game' : 'games')}
    </div>
    <div className="row challenge-buttons">
      <button className="btn primary" disabled={busy}>{upcoming && !goal ? 'Take the challenge' : 'Save goal'}</button>
      {upcoming && goal && <button type="button" disabled={busy} onClick={cancel}>Cancel</button>}
      {goal && <button className="link" type="button" disabled={busy} onClick={() => save(null)}>Remove goal</button>}
    </div>
    {upcoming && shared && <p className="muted">Removing this goal also disables its share link.</p>}
  </form>
}

function GamePicker<T extends {title: string}>({games, filter, children}: {
  games: T[], filter?: ReactNode, children: (game: T) => ReactNode
}) {
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(40)
  const results = games.filter(game => matchesTitle(game.title, search))
  return <>
    <div className="row">
      {filter}
      <input type="search" aria-label="Find a game" placeholder="Find a game" value={search}
        onChange={event => setSearch(event.target.value)}/>
    </div>
    <div className="year-results">
      {!results.length && <p className="muted">No matching games.</p>}
      {results.slice(0, limit).map(children)}
      {results.length > limit && <button className="link" onClick={() => setLimit(limit + 40)}>Show more games</button>}
    </div>
  </>
}

function Award({games, pick, choose, busy}: {
  games: YearGame[], pick: string | null, choose: (title: string | null) => void, busy: boolean
}) {
  const favorite = gameOfYear(games, pick)
  return <div className="stack">
    <h2 id="dialog-title">Game of the year</h2>
    <GamePicker games={games}>
      {game => <button className="row" key={game.title} disabled={busy}
        aria-pressed={game === favorite} onClick={() => choose(game.title)}>
        <span className="mini"><Cover game={game}/></span><span className="game-title">{game.title}</span>
        {game === favorite && <Crown className="push" size={18}/>}
      </button>}
    </GamePicker>
    {pick && <button className="link" disabled={busy} onClick={() => choose(null)}>Remove pick</button>}
  </div>
}

function Finishes({games, year, monthCount, update}: Pick<Props, 'games' | 'year' | 'monthCount' | 'update'>) {
  const [month, setMonth] = useState(monthCount)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sorted = games.toSorted((a, b) => Number(b.status === 'Beaten') - Number(a.status === 'Beaten'))

  async function toggle(game: Game, finished: boolean) {
    setBusy(true)
    setError('')
    try {
      await update(game, {finish: {year, month: finished ? null : month}})
    } catch {
      setError('Could not update this finish. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="stack year-finishes">
    <h2 id="dialog-title">Finishes in {year}</h2>
    <p className="muted">Pick a month, then tap a game to log it. Tap a checked game to remove its finish. Your library status stays the same.</p>
    {error && <p className="error" role="alert">{error}</p>}
    <GamePicker games={sorted} filter={<Dropdown label="Finish month" value={String(month)}
      onChange={value => setMonth(Number(value))}
      options={months.slice(0, monthCount).map((label, i) => ({label, value: String(i + 1)}))}/>}>
      {game => {
        const date = Object.keys(game.activity ?? {}).find(key => key.startsWith(year + '-') && game.activity?.[key].finished)
        return <button className="row" key={game.id} disabled={busy} aria-pressed={!!date} onClick={() => toggle(game, !!date)}>
          <span className="mini"><Cover game={game}/></span>
          <span className="game-title">{game.title}<small>{game.platform} · {game.status}</small></span>
          {date ? <span className="row push">{months[Number(date.slice(5)) - 1].slice(0, 3)}<Check size={17}/></span>
            : <CirclePlus className="push" size={17}/>}
        </button>
      }}
    </GamePicker>
  </div>
}

function ShareYear({year, id, change, busy, upcoming}: {
  year: number, id: string | null, change: (shared: boolean) => void, busy: boolean, upcoming: boolean
}) {
  const [message, setMessage] = useState('')
  const url = location.origin + '/year/' + id
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setMessage('Link copied')
    } catch {
      setMessage('Select the link above to copy it.')
    }
  }
  async function share() {
    try {
      await navigator.share({title: 'My ' + year + (upcoming ? ' Year Challenge' : ' in games'), url})
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) setMessage('Try copying the link instead.')
    }
  }
  return <div className="stack">
    <h2 id="dialog-title">Share {year}</h2>
    <p className="muted">{upcoming
      ? 'Anyone with the link can see your username and goal. Starting January 1, the same link will show your games, monthly activity and game of the year.'
      : 'Anyone with this link can see your username, goal, pick and games played in ' + year + ', including monthly activity. It updates as you play.'}
      {' '}Hidden games and notes stay private.</p>
    {!id ? <button className="btn primary" disabled={busy} onClick={() => change(true)}><Link2 size={16}/>Create link</button>
      : <>
        <div className="row">
          <input aria-label="Share link" readOnly value={url} onFocus={event => event.target.select()}/>
          <a href={url} className="icon-btn" target="_blank" rel="noreferrer" aria-label="Preview recap"><ExternalLink size={18}/></a>
        </div>
        <div className="row">
          <button className="btn primary wide" onClick={copy}><Copy size={15}/>Copy link</button>
          {typeof navigator.share === 'function' && <button className="btn wide" onClick={share}><Share2 size={15}/>Share</button>}
        </div>
        {message && <p role="status" className="muted">{message}</p>}
        <button className="link" disabled={busy} onClick={() => change(false)}>Disable link</button>
      </>}
  </div>
}

export function YearInGames({games, year, monthCount, period, guest, signIn, update, openChallenge}: Props) {
  const upcoming = monthCount === 0
  const recap = useMemo(() => yearGames(games, year), [games, year])
  const [settings, setSettings] = useState<YearSettings>()
  const [panel, setPanel] = useState<'goal' | 'share' | 'finishes' | 'award'>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const path = '/api/years/' + year
  const key = 'backlog.guest.year.' + year

  useEffect(() => {
    let active = true
    async function load() {
      setError('')
      try {
        const data = guest ? {...privateYear, ...JSON.parse(localStorage.getItem(key) ?? '{}')} : await api<YearSettings>(path)
        if (active) setSettings(data)
      } catch {
        if (active) setError('Could not load your goal and sharing settings.')
      }
    }
    void load()
    return () => { active = false }
  }, [path, key, guest, attempt])

  function close() {
    if (!busy) {
      setError('')
      setPanel(undefined)
    }
  }

  async function save(changes: {goal: number | null} | {shared: boolean} | {pick: string | null}) {
    setBusy(true)
    setError('')
    try {
      if (guest && !('shared' in changes)) {
        const next = {...privateYear, ...settings, ...changes}
        localStorage.setItem(key, JSON.stringify(next))
        setSettings(next)
      } else {
        setSettings(await api<YearSettings>(path, 'PUT', changes))
      }
      if (!('shared' in changes) || !changes.shared) setPanel(undefined)
    } catch {
      setError('Could not save changes. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const pending = error ? <p className="error" role="alert">{error} <button className="link" onClick={() => setAttempt(attempt + 1)}>Retry</button></p>
    : <Skeleton view="lines"/>
  const editingChallenge = upcoming && panel === 'goal'
  const editor = settings && <GoalForm key={settings.goal} goal={settings.goal} busy={busy} upcoming={upcoming}
    shared={!!settings.shareId} save={goal => save({goal})} cancel={close}/>
  const actions = settings ? <div className="row year-actions">
    <button className="row" onClick={() => setPanel('goal')}>
      {settings.goal ? <><Pencil size={15}/>Edit goal</> : <><Target size={17}/>Set goal</>}
    </button>
    {!!games.length && <button className="row" onClick={() => setPanel('finishes')}><CirclePlus size={17}/>Log finishes</button>}
    {openChallenge && <button className="row next-challenge" onClick={openChallenge}>
      <Trophy size={17}/>{year + 1} Year Challenge<ArrowRight size={16}/>
    </button>}
  </div> : pending

  return <section className="stats">
    <div className="row stats-heading">
      <h1 className="section-title">Statistics</h1>{period}
      {(recap.length > 0 || settings?.goal || settings?.shareId) && <button className="btn push" disabled={!settings || busy || editingChallenge}
        onClick={() => guest ? signIn() : setPanel('share')}>
        {settings?.shareId ? <Link2 size={16}/> : <Share2 size={16}/>}Share
      </button>}
    </div>
    {upcoming ? <>
      <ChallengeBanner year={year} goal={editingChallenge ? null : settings?.goal}>
        {!settings ? pending : !settings.goal || editingChallenge ? editor :
          <button className="btn" onClick={() => setPanel('goal')}><Pencil size={15}/>Edit goal</button>}
        {settings && panel !== 'share' && error && <p className="error" role="alert">{error}</p>}
      </ChallengeBanner>
      <p className="muted challenge-note">In {year}, mark a game as <b>Beaten</b> or use <b>Log finishes</b> in Statistics.
        Each game counts once across all platforms.{guest && ' Guest goals stay on this device.'}</p>
    </> : <YearRecap year={year} games={recap} goal={settings?.goal} pick={settings?.pick}
      demo={guest && games.some(game => game.id.startsWith('sample-'))} actions={actions}
      choose={settings ? () => setPanel('award') : undefined}/>}
    {panel && settings && !editingChallenge && <Modal close={close}>
      {panel === 'finishes' && <Finishes games={games} year={year} monthCount={monthCount} update={update}/>}
      {panel === 'award' && <Award games={recap} pick={settings.pick} busy={busy} choose={pick => save({pick})}/>}
      {panel === 'share' && <ShareYear year={year} id={settings.shareId} busy={busy} upcoming={upcoming} change={shared => save({shared})}/>}
      {panel === 'goal' && <div className="stack"><h2 id="dialog-title">{year} Year Challenge</h2>{editor}</div>}
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>}
  </section>
}
