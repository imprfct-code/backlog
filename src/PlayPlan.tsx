import * as motion from 'motion/react-m'
import { useState } from 'react'
import { Check, ChevronRight, ExternalLink, MapPinned, PinOff, Play, Route, X } from 'lucide-react'
import type { Game, GameTimes, PlayPlan } from '../shared'
import { Cover } from './ui'
import { duration, gameEstimate } from './games'
import { localDate, stepDates, stepSlots } from './plan'
import './play-plan.css'

const short = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const full = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })
const done = (game: Game) => game.status === 'Beaten'

export const goals = { main: 'Main story', extra: 'Main + extras', complete: 'Completionist' }
export const strategies = { balanced: 'Balanced', quantity: 'Finish more games', longest: 'Longest games first' }

type Props = {
  plan: PlayPlan
  games: Game[]
}

export function TimeSource({id, title}: {id?: number, title: string}) {
  if (!id) return null
  return (
    <a className="time-source" href={'https://howlongtobeat.com/game/' + id}
      aria-label={'View ' + title + ' on HowLongToBeat'} title="View on HowLongToBeat"
      target="_blank" rel="noreferrer"><ExternalLink size={15}/></a>
  )
}

function stops(plan: PlayPlan, games: Game[]) {
  const library = new Map(games.map(game => [game.id, game]))
  const dates = stepDates(plan)
  const slots = stepSlots(plan)
  const active = new Set<number>()
  return plan.steps.map(({id, minutes}, i) => {
    const game = library.get(id)!
    const slot = slots[i]
    const ready = !active.has(slot) && !done(game) && game.status !== 'Dropped'
    if (ready) active.add(slot)
    return {game, minutes, date: dates[i], slot, ready}
  })
}

export function nextPlannedGame(plan: PlayPlan, games: Game[]) {
  return stops(plan, games).find(stop => stop.ready)?.game
}

function progress(route: ReturnType<typeof stops>, deadline: string) {
  const finished = route.filter(({game}) => done(game)).length
  const dropped = route.filter(({game}) => game.status === 'Dropped').length
  let title = 'Your play plan'
  if (finished === route.length) title = 'Plan complete'
  else if (finished + dropped === route.length) title = 'Plan ended'
  else if (deadline < localDate()) title = 'Plan overdue'
  const summary = finished + ' of ' + route.length + ' finished' + (dropped ? ', ' + dropped + ' dropped' : '')
  return {title, summary}
}

export function PlanBar({plan, games, open}: Props & {open: () => void}) {
  const route = stops(plan, games)
  const next = route.filter(stop => stop.ready)
  const {title, summary} = progress(route, plan.deadline)
  return (
    <button className="plan-bar" onClick={open} aria-label="View pinned plan">
      <MapPinned size={20}/>
      <span className="plan-caption">
        <strong>{title}</strong>
        <span>{summary} by {full.format(Date.parse(plan.deadline))}</span>
      </span>
      <span className="plan-covers">
        {(next.length ? next : route.slice(0, 3)).map(({game}) => <span className="mini" key={game.id}><Cover game={game}/></span>)}
      </span>
      {!!next.length && <span className="plan-next">Up next <strong>{next.map(({game}) => game.title).join(', ')}</strong></span>}
      <span className="plan-open">View plan <ChevronRight size={17}/></span>
    </button>
  )
}

export function PlanSteps({plan, games, times, skip, edit, start, finish, busy}: Props & {
  times?: Record<string, GameTimes> | null
  skip?: (game: Game) => void
  edit?: (game: Game) => void
  start?: (game: Game) => void
  finish?: (game: Game) => void
  busy?: boolean
}) {
  const route = stops(plan, games)
  return (
    <motion.ol className="plan-steps" layoutScroll>
      {route.map(({game, minutes, date, slot, ready}, i) => {
        const sourceId = gameEstimate(game, times?.[game.title], plan.goal)?.sourceId
        const playing = game.status === 'Playing'
        const action = playing ? finish : ready ? start : undefined
        const label = playing ? 'Mark ' + game.title + ' as beaten' : 'Start ' + game.title
        const info = <>
          <span className="mini"><Cover game={game}/></span>
          <span className="match-info">
            <span className="game-title" title={game.title}>{game.title}</span>
            <span className="muted">{edit ? game.status : game.minutes ? duration(game.minutes) + ' played' : game.platform}</span>
            <span className="plan-when">{duration(minutes)}<time dateTime={date} title={full.format(Date.parse(date))}>By {short.format(Date.parse(date))}</time></span>
          </span>
        </>
        return (
          <motion.li layout="position" key={game.id} data-finished={done(game)} data-ready={ready} data-slot={slot}>
            <span className="plan-stop" title={'Game ' + (i + 1) + ', slot ' + slot}>
              {done(game) ? <Check size={14}/> : i + 1}
            </span>
            {edit ? <button className="step-info" onClick={() => edit(game)}>{info}</button> : <div className="step-info">{info}</div>}
            {skip ? <button className="icon-btn" onClick={() => skip(game)}
              aria-label={'Skip ' + game.title} title="Find a different game"><X size={17}/></button> :
              action ? <button className="icon-btn plan-action" disabled={busy} data-playing={playing}
                onClick={() => action(game)} aria-label={label} title={label}>
                {playing ? <Check size={17}/> : <Play size={16}/>}
              </button> : <TimeSource id={sourceId} title={game.title}/>}
          </motion.li>
        )
      })}
    </motion.ol>
  )
}

export function PinnedPlan({plan, games, times, start, finish, edit, change, unpin}: Props & {
  times?: Record<string, GameTimes> | null
  start: (games: Game[]) => Promise<void>
  finish: (game: Game) => Promise<void>
  edit: (game: Game) => void
  change: () => void
  unpin: () => Promise<void>
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const route = stops(plan, games)
  const {title, summary} = progress(route, plan.deadline)
  const pending = route.filter(({ready, game}) => ready && game.status !== 'Playing').map(stop => stop.game)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await action() }
    catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <div className="stack pinned-plan">
      <h2 id="dialog-title">{title}</h2>
      <p className="muted">{goals[plan.goal]} in {duration(plan.budget)} by {full.format(Date.parse(plan.deadline))}</p>
      <p className="plan-priority">{strategies[plan.strategy]}<span>{plan.parallel} at a time</span></p>
      <p className="muted" role="status">{summary}</p>
      <PlanSteps plan={plan} games={games} times={times} edit={edit} busy={busy}
        start={game => run(() => start([game]))} finish={game => run(() => finish(game))}/>
      <div className="picker-footer">
        {error && <p role="alert" className="error">{error}</p>}
        {!!pending.length && <button className="btn primary" disabled={busy} onClick={() => run(() => start(pending))}>
          <Play size={15}/>{pending.length === 1 ? 'Mark as playing' : 'Start ' + pending.length + ' games'}
        </button>}
        <div className="row">
          <button className="tool" disabled={busy} onClick={() => run(unpin)}><PinOff size={15}/>Unpin</button>
          <button className="tool push" disabled={busy} onClick={change}><Route size={16}/>Replan</button>
        </div>
      </div>
    </div>
  )
}
