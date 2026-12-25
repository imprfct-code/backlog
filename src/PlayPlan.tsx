import * as motion from 'motion/react-m'
import { useState } from 'react'
import { Check, ChevronRight, CircleX, ExternalLink, MapPinned, PinOff, Play, Route } from 'lucide-react'
import type { Game, GameTimes, PlayPlan } from '../shared'
import { Cover } from './ui'
import { duration } from './games'
import { stepDates, stepSlots } from './plan'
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

export function PlanBar({plan, games, open}: Props & {open: () => void}) {
  const route = stops(plan, games)
  const next = route.filter(stop => stop.ready)
  const finished = route.filter(({game}) => done(game)).length
  return (
    <button className="plan-bar" onClick={open} aria-label="View pinned plan">
      <MapPinned size={20}/>
      <span className="plan-caption">
        <strong>{finished === route.length ? 'Plan complete' : 'Your play plan'}</strong>
        <span>{finished} of {route.length} finished by {full.format(Date.parse(plan.deadline))}</span>
      </span>
      <span className="plan-covers">
        {(next.length ? next : route.slice(0, 3)).map(({game}) => <span className="mini" key={game.id}><Cover game={game}/></span>)}
      </span>
      {!!next.length && <span className="plan-next">Up next <strong>{next.map(({game}) => game.title).join(', ')}</strong></span>}
      <span className="plan-open">View plan <ChevronRight size={17}/></span>
    </button>
  )
}

export function PlanSteps({plan, games, times, skip, edit, start, busy}: Props & {
  times?: Record<string, GameTimes> | null
  skip?: (game: Game) => void
  edit?: (game: Game) => void
  start?: (game: Game) => void
  busy?: boolean
}) {
  const route = stops(plan, games)
  return (
    <motion.ol className="plan-steps" layoutScroll>
      {route.map(({game, minutes, date, slot, ready}, i) => {
        const source = times?.[game.title]
        const info = <>
          <span className="mini"><Cover game={game}/></span>
          <span className="match-info">
            <span className="game-title" title={game.title}>{game.title}</span>
            <span className="muted">{edit ? game.status : game.minutes ? duration(game.minutes) + ' played' : game.platform}</span>
          </span>
        </>
        return (
          <motion.li layout="position" key={game.id} data-finished={done(game)} data-ready={ready} data-slot={slot}>
            <span className="plan-stop" title={'Game ' + (i + 1) + ', slot ' + slot}>
              {done(game) ? <Check size={14}/> : i + 1}
            </span>
            {edit ? <button className="step-info" onClick={() => edit(game)}>{info}</button> : <div className="step-info">{info}</div>}
            <span className="plan-when">{duration(minutes)}<time dateTime={date} title={full.format(Date.parse(date))}>By {short.format(Date.parse(date))}</time></span>
            {skip ? <button className="icon-btn" onClick={() => skip(game)}
              aria-label={'Skip ' + game.title} title="Find a different game"><CircleX size={16}/></button> :
              ready && game.status !== 'Playing' && start ?
                <button className="icon-btn plan-start" disabled={busy} onClick={() => start(game)}
                  aria-label={'Start ' + game.title} title={'Start ' + game.title}><Play size={16}/></button> :
                source && <a className="time-source" href={'https://howlongtobeat.com/game/' + source.id}
                  target="_blank" rel="noreferrer" aria-label={'View ' + game.title + ' on HowLongToBeat'}><ExternalLink size={15}/></a>}
          </motion.li>
        )
      })}
    </motion.ol>
  )
}

export function PinnedPlan({plan, games, times, start, edit, change, unpin}: Props & {
  times?: Record<string, GameTimes> | null
  start: (games: Game[]) => Promise<void>
  edit: (game: Game) => void
  change: () => void
  unpin: () => Promise<void>
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = stops(plan, games).filter(({ready, game}) => ready && game.status !== 'Playing').map(stop => stop.game)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await action() }
    catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <div className="stack pinned-plan">
      <h2 id="dialog-title">Your play plan</h2>
      <p className="muted">{goals[plan.goal]} in {duration(plan.budget)} by {full.format(Date.parse(plan.deadline))}</p>
      <p className="plan-priority">{strategies[plan.strategy]}<span>{plan.parallel} at a time</span></p>
      <PlanSteps plan={plan} games={games} times={times} edit={edit} busy={busy} start={game => run(() => start([game]))}/>
      {error && <p role="alert" className="error">{error}</p>}
      {!!pending.length && <button className="btn primary" disabled={busy} onClick={() => run(() => start(pending))}>
        <Play size={15}/><span>{pending.length === 1 ? 'Mark as playing' : 'Start ' + pending.length + ' games'}</span>
      </button>}
      <div className="row">
        <button className="tool" disabled={busy} onClick={() => run(unpin)}><PinOff size={15}/>Unpin</button>
        <button className="tool push" disabled={busy} onClick={change}><Route size={16}/>Replan</button>
      </div>
    </div>
  )
}
