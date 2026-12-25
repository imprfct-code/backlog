import { useState } from 'react'
import { AnimatePresence, useReducedMotion } from 'motion/react'
import * as motion from 'motion/react-m'
import { Dices, ExternalLink, Minus, Pin, Play, Plus, RefreshCcw, Route } from 'lucide-react'
import type { Game, GameTimes, PlayPlan } from '../shared'
import { Deadline } from './Deadline'
import { buildSteps, localDate } from './plan'
import { goals, PlanSteps, strategies } from './PlayPlan'
import { Dropdown } from './Dropdown'
import { duration } from './games'
import { ActiveMark, Cover, PlatformIcon } from './ui'
import './picker.css'

type Props = {
  games: Game[]
  timed: boolean
  plan: PlayPlan | null
  pin: (plan: PlayPlan) => Promise<void>
  times: Record<string, GameTimes> | null | undefined
  retryTimes: () => void
  start: (game: Game) => Promise<void>
  edit: (game: Game) => void
  add: () => void
}

function nextWeek() {
  const date = new Date()
  date.setDate(date.getDate() + 7)
  return localDate(date)
}
const strategyOptions = Object.entries(strategies).map(([value, label]) => ({value, label}))
const goalOptions = Object.entries(goals).map(([value, label]) => ({value, label}))
type Goal = keyof typeof goals

function deal(games: Game[], keep: Game[] = []) {
  const cards = [...keep]
  const pool = games.filter(game => !keep.some(card => card.id === game.id))
  while (cards.length < 3 && pool.length) {
    cards.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
  }
  return cards
}

type Hand = { cards: Game[], turn: number, direction: number }

function PickDeck({hand, reroll}: {hand: Hand, reroll?: (direction: number) => void}) {
  const reduce = useReducedMotion()
  return (
    <div className="pick-deck" aria-hidden="true" title={reroll ? 'Swipe or drag to reroll' : undefined}>
      <AnimatePresence custom={hand.direction}>
        {hand.cards.map((game, index) => (
          <motion.div className="small-cover" key={hand.turn + index} data-active={index === 0 && !!reroll}
            style={{zIndex: -hand.turn - index}}
            initial={reduce ? false : {opacity: 0, y: 10, rotate: 0, scale: .92}}
            animate={{opacity: 1, y: index * 3, rotate: [0, -10, 10][index], scale: 1 - index * .03}}
            transition={reduce ? {duration: 0} : {type: 'spring', stiffness: 410, damping: 28}}
            variants={{discard: (direction: number) => reduce ? {opacity: 0} : {
              x: direction * 180, y: -18, rotate: direction * 22, opacity: 0, pointerEvents: 'none',
              transition: {duration: .24, ease: 'easeOut'},
            }}}
            exit="discard"
            drag={index === 0 && reroll ? 'x' : false}
            dragConstraints={{left: 0, right: 0}} dragElastic={reduce ? 0 : .65} dragMomentum={false}
            whileDrag={reduce ? undefined : {scale: 1.04}}
            onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
            onDragEnd={(event, {offset, velocity}) => {
              if (event.type === 'pointercancel' || Math.abs(offset.x) <= Math.abs(offset.y)) return
              if (Math.abs(offset.x) >= 40 || (Math.abs(offset.x) > 14 && Math.abs(velocity.x) > 500)) {
                reroll?.(Math.sign(offset.x))
              }
            }}>
            <Cover game={game}/>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

function Source({id, title}: {id: number, title: string}) {
  return (
    <a className="time-source" href={'https://howlongtobeat.com/game/' + id}
      aria-label={'View ' + title + ' on HowLongToBeat'} title="View on HowLongToBeat"
      target="_blank" rel="noreferrer"><ExternalLink size={15}/></a>
  )
}

export default function Picker({games, timed, times, retryTimes, start, edit, add, plan, pin}: Props) {
  const backlog = games.filter(game => game.status === 'Backlog')
  const [hand, setHand] = useState<Hand>(() => ({cards: timed ? [] : deal(backlog), turn: 0, direction: -1}))
  const pick = hand.cards[0]
  const saved = timed ? plan : null
  const [planning, setPlanning] = useState(true)
  const [hours, setHours] = useState(saved ? String(Number((saved.budget / 60).toFixed(2))) : '10')
  const [deadline, setDeadline] = useState(() => saved && saved.deadline >= localDate() ? saved.deadline : nextWeek())
  const [strategy, setStrategy] = useState<PlayPlan['strategy']>(saved?.strategy ?? 'balanced')
  const [parallel, setParallel] = useState<PlayPlan['parallel']>(saved?.parallel ?? 3)
  const [goal, setGoal] = useState<Goal>(saved?.goal ?? 'main')
  const [includeStarted, setIncludeStarted] = useState(saved?.includeStarted ?? true)
  const [remaining, setRemaining] = useState(saved?.remaining ?? true)
  const [skipped, setSkipped] = useState<string[]>([])
  const [visible, setVisible] = useState(40)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function estimate(game: Game) {
    const minutes = times?.[game.title]?.[goal]
    return minutes ? minutes - (remaining ? game.minutes : 0) : null
  }

  const pool = includeStarted
    ? games.filter(game => ['Playing', 'Paused', 'Backlog'].includes(game.status))
    : backlog.filter(game => !game.minutes)
  const limit = Math.round(Number(hours) * 60)
  const today = localDate()
  const days = (Date.parse(deadline) - Date.parse(today)) / 86_400_000 + 1
  const invalid = !Number.isFinite(limit) || limit < 1 || limit > 600000
  const tooShort = planning && limit > days * 1440
  const matches: {game: Game, minutes: number}[] = []
  let missing = 0
  let pastEstimate = false
  if (timed && times) {
    for (const game of pool) {
      const minutes = estimate(game)
      if (minutes === null) missing++
      else if (minutes <= 0) pastEstimate = true
      else if (minutes <= limit) matches.push({game, minutes})
    }
    matches.sort((a, b) => a.minutes - b.minutes)
  }
  const options = timed ? matches.map(match => match.game) : backlog
  const steps = timed && planning && !invalid && !tooShort
    ? buildSteps(matches.filter(({game}) => !skipped.includes(game.id)), limit, strategy)
    : []
  const draft = { start: today, deadline, goal, strategy, parallel, remaining, includeStarted, steps, budget: limit }
  const used = steps.reduce((sum, step) => sum + step.minutes, 0)

  async function savePlan() {
    setBusy(true)
    setError('')
    try { await pin(draft) }
    catch (err) { setError((err as Error).message); setBusy(false) }
  }

  function choose(cards: Game[], direction = -1) {
    setError('')
    setHand({cards, turn: hand.turn + 1, direction})
  }

  function reroll(direction: number) {
    choose(deal(options, hand.cards.slice(1)), direction)
  }

  function timeResults() {
    if (!pool.length) return <button className="link" onClick={add}>Add a game to your backlog</button>
    if (times === undefined) return <p role="status" className="muted">Loading HowLongToBeat estimates…</p>
    if (times === null) return (
      <p role="alert" className="error">Couldn’t load HowLongToBeat estimates. <button className="link" onClick={retryTimes}>Try again</button></p>
    )
    if (invalid) return <p className="muted" role="alert">Enter between one minute and 10,000 hours.</p>
    if (tooShort) return <p className="muted" role="alert">Choose a later date or reduce the hours to fit {days === 1 ? 'one day' : days + ' days'}.</p>
    const source = <p className="muted time-credit">HowLongToBeat estimates{missing > 0 && <span>{missing} unavailable</span>}</p>
    if (!matches.length) return <>
      <p>No games fit yet.</p>
      <p className="muted">{pastEstimate ? 'Turn off “Subtract time played” to include games past their estimate.' :
        'Try more hours, a different goal or include games in progress.'}</p>
      {source}
    </>
    if (planning) return <>
      <div className="row plan-total">
        <h3>{steps.length} {steps.length === 1 ? 'game' : 'games'}</h3>
        <span className="push">{duration(used)} of {duration(limit)}</span>
      </div>
      <div className="plan-usage" aria-hidden="true">
        {steps.map(step => <span key={step.id} style={{width: (step.minutes / limit * 100) + '%'}}/>)}
      </div>
      {steps.length > 0 ? <PlanSteps games={games} plan={draft} skip={game => setSkipped([...skipped, game.id])}/> :
        <p className="muted">You skipped all matching games.</p>}
      {!!skipped.length && <button className="link" onClick={() => setSkipped([])}>Restore skipped games ({skipped.length})</button>}
      {source}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy || !steps.length} onClick={savePlan}>
        <Pin size={16}/>{saved ? 'Replace pinned plan' : 'Pin to library'}
      </button>
    </>
    return (
      <>
        <button className="btn primary" onClick={() => choose(deal(options))}>
          <Dices size={17}/>Pick from {matches.length} {matches.length === 1 ? 'game' : 'games'}
        </button>
        <div className="time-matches">
          {matches.slice(0, visible).map(({game, minutes}) => (
            <div key={game.id} className="time-match">
              <button onClick={() => choose(deal(options, [game]))}>
                <span className="mini"><Cover game={game}/></span>
                <span className="match-info">
                  <span className="game-title">{game.title}</span>
                  <span className="muted">{game.minutes > 0 ? duration(game.minutes) + ' played' : game.platform}</span>
                </span>
                <span className="time">{duration(minutes)}</span>
              </button>
              <Source id={times[game.title].id} title={game.title}/>
            </div>
          ))}
          {matches.length > visible && <button className="btn wide" onClick={() => setVisible(visible + 40)}>Show more</button>}
        </div>
        {source}
      </>
    )
  }

  if (!pick && timed) {
    return (
      <div className="time-picker">
        <h2 id="dialog-title">Pick by time</h2>
        <div className="timed-content">
          <div className="time-controls">
            <div className="pick-mode" role="group" aria-label="Pick mode">
              <button aria-pressed={planning} onClick={() => setPlanning(true)}>
                {planning && <ActiveMark group="pick-mode"/>}<Route size={16}/>Plan a route
              </button>
              <button aria-pressed={!planning} onClick={() => setPlanning(false)}>
                {!planning && <ActiveMark group="pick-mode"/>}<Dices size={16}/>One game
              </button>
            </div>
            {planning && <div className="field">Finish by
              <Deadline value={deadline} onChange={setDeadline}/>
            </div>}
            <div className="field">
              <label htmlFor="hours-available">{planning ? 'Total hours available' : 'Hours available'}</label>
              <div className="hour-stepper">
                <button aria-label="One hour less" disabled={Number(hours) <= 1}
                  onClick={() => setHours(String(Number(hours) - 1))}><Minus size={16}/></button>
                <input id="hours-available" type="number" step="any" min="0" max="10000" inputMode="decimal"
                  required value={hours} onChange={event => setHours(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !planning && !invalid && !event.repeat && options.length) choose(deal(options))
                  }}/>
                <button aria-label="One hour more" disabled={Number(hours) >= 10000}
                  onClick={() => setHours(String(Number(hours) + 1))}><Plus size={16}/></button>
              </div>
              <div className="presets" role="group" aria-label="Hours available">
                {[2,5,10,20,40].map(h => <button key={h} aria-pressed={h === Number(hours)}
                  onClick={() => setHours(String(h))}>{h}h</button>)}
              </div>
            </div>
            <div className="field">Goal
              <Dropdown label="Goal" value={goal} options={goalOptions} onChange={value => setGoal(value as Goal)}/>
            </div>
            {planning && <>
              <div className="field">Priority
                <Dropdown label="Priority" value={strategy} options={strategyOptions}
                  onChange={value => setStrategy(value as PlayPlan['strategy'])}/>
              </div>
              <div className="parallel-setting">
                Games at once
                <div role="group" aria-label="Games at once" className="pick-mode">
                  {([1, 2, 3] as const).map(count =>
                    <button key={count} aria-pressed={count === parallel} onClick={() => setParallel(count)}>
                      {count === parallel && <ActiveMark group="parallel-count"/>}{count}
                    </button>)}
                </div>
              </div>
            </>}
            <label className="picker-toggle">
              <input type="checkbox" checked={includeStarted} onChange={event => setIncludeStarted(event.target.checked)}/>
              Include games in progress
            </label>
            <label className="picker-toggle">
              <input type="checkbox" checked={remaining} onChange={event => setRemaining(event.target.checked)}/>
              Subtract time played
            </label>
          </div>
          <div className="time-results">{timeResults()}</div>
        </div>
      </div>
    )
  }

  if (!pick) return (
    <div className="stack">
      <h2 id="dialog-title">Your backlog is empty</h2>
      <p className="muted">Add a game with the Backlog status to get a random pick.</p>
      <button className="btn primary" onClick={add}>Add game</button>
    </div>
  )

  const minutes = estimate(pick)
  const source = times?.[pick.title]
  return (
    <div className="stack">
      <h2 id="dialog-title">{timed ? 'Fits your time' : 'Your random pick'}</h2>
      <div className="pick">
        <PickDeck hand={hand} reroll={hand.cards.length > 1 && !busy ? reroll : undefined}/>
        <div className="pick-info" aria-live="polite" aria-atomic="true">
          <h3 title={pick.title} key={pick.id}>{pick.title}</h3>
          <p className="muted row"><PlatformIcon platform={pick.platform}/>{pick.platform}{pick.genre && <span>{pick.genre}</span>}</p>
          {source && minutes !== null && minutes > 0 ? <p className="row">
            <span>{goals[goal]}</span>
            <span>~{duration(minutes)}{remaining && pick.minutes > 0 ? ' left' : ''}</span>
            <Source id={source.id} title={pick.title}/>
          </p> : <p>{pick.minutes ? duration(pick.minutes) + ' played' : 'Unplayed'}</p>}
        </div>
        <button className="link" onClick={() => edit(pick)}>Game details</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row pick-actions">
        {hand.cards.length > 1 && <button className="btn" disabled={busy}
          onClick={() => reroll(-1)}>
          <RefreshCcw size={15}/> Reroll
        </button>}
        <button className="btn primary wide" disabled={busy} onClick={async () => {
          setBusy(true)
          try { await start(pick) }
          catch (err) { setError((err as Error).message); setBusy(false) }
        }}><Play size={15}/>{pick.status === 'Playing' ? 'Keep playing' : 'Mark as playing'}</button>
      </div>
      {timed && <button className="link" disabled={busy} onClick={() => choose([])}>Back to matches</button>}
    </div>
  )
}
