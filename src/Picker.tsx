import { Skeleton } from './Skeleton'
import { useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { AnimatePresence, useReducedMotion } from 'motion/react'
import * as motion from 'motion/react-m'
import { ArrowRight, ChevronDown, Clock3, Dices, ExternalLink, Info, Minus, Pin, Play, Plus, RefreshCcw, Route, SlidersHorizontal, ThumbsDown } from 'lucide-react'
import type { Game, GameTimes, PlayPlan } from '../shared'
import type { ListView } from './listGames'
import { Deadline } from './Deadline'
import { buildSteps, localDate } from './plan'
import { goals, PlanSteps, strategies, TimeSource } from './PlayPlan'
import { ActionMenu } from './ActionMenu'
import { Dropdown } from './Dropdown'
import { useRecommendations } from './Recommendations'
import { duration, gameEstimate } from './games'
import { ActiveMark, Cover, DialogContainer, MoreButton, PlatformIcon } from './ui'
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
const pickModes = [
  {value: 'forYou', label: 'For you'},
  {value: 'main', label: 'Main game'},
  {value: 'side', label: 'Side game'},
  {value: 'random', label: 'Random'},
] as const
type Choice = {mode: typeof pickModes[number]['value'], main?: Game, pairId?: string}
const maxMinutes = 600_000
type Goal = keyof typeof goals
type Match = {game: Game, minutes: number, sourceId?: number}

function hoursValue(minutes: number) {
  return String(Number((minutes / 60).toFixed(2)))
}

function shuffle(games: Game[], first?: Game) {
  const cards = first ? games.filter(game => game.id !== first.id) : [...games]
  for (let i = cards.length - 1; i > 0; i--) {
    const index = Math.floor(Math.random() * (i + 1))
    const card = cards[i]
    cards[i] = cards[index]
    cards[index] = card
  }
  if (first) cards.unshift(first)
  return cards
}

type Hand = { cards: Game[], turn: number, direction: number }

function nextHand(hand: Hand, direction: number): Hand {
  if (hand.cards.length < 2) return hand
  const turn = hand.turn + 1
  if (turn % hand.cards.length) return {...hand, turn, direction}
  const cards = shuffle(hand.cards)
  if (cards[0] === hand.cards.at(-1)) [cards[0], cards[1]] = [cards[1], cards[0]]
  return {cards, turn, direction}
}

function PickDeck({hand, from, reroll}: {hand: Hand, from: number, reroll?: (direction: number) => void}) {
  const reduce = useReducedMotion()
  return (
    <div className="pick-deck" aria-hidden="true" title={reroll ? 'Swipe or drag to reroll' : undefined}>
      <AnimatePresence custom={hand.direction}>
        {hand.cards.slice(from, from + 3).map((game, index) => (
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

export default function Picker({lists, initialList, ...props}: Props & {lists: ListView[], initialList?: string}) {
  const [id, setId] = useState(initialList ?? '')
  const [choice, setChoice] = useState<Choice>({mode: 'forYou'})
  const active = lists.find(view => view.list.id === id)
  const options = [{value: '', label: 'All games'}, ...lists.map(({list}) => ({value: list.id, label: list.name}))]
  const source = lists.length ? <Dropdown label="Pick from list" className="pick-source"
    value={id} onChange={setId} options={options}/> : null
  if (props.times === undefined) return <div className="stack">
    <h2 id="dialog-title">{props.timed ? 'Pick by time' : 'Pick a game'}</h2>{source}<Skeleton view="rows"/>
  </div>
  return <PickGames key={id} {...props} games={active?.games ?? props.games} source={source} scoped={!!active}
    choice={choice} setChoice={setChoice}/>
}

function PickGames({games, timed, times, retryTimes, start, edit, add, plan, pin, source, scoped, choice, setChoice}:
  Props & {source: ReactNode, scoped: boolean, choice: Choice, setChoice: (choice: Choice) => void}) {
  const dialog = useContext(DialogContainer)
  const {personalized, match: recommendation, byRecommendation, forRole, playing, isDismissed, dismiss, restore} = useRecommendations()
  const backlog = useMemo(() => timed ? [] : games.filter(game => game.status === 'Backlog'), [games, timed])
  const suggestions = useMemo(() => personalized ? backlog.filter(recommendation).sort(byRecommendation) : [],
    [personalized, backlog, recommendation, byRecommendation])
  const mode = timed || (choice.mode === 'forYou' && !suggestions.length) ? 'random' : choice.mode
  const anchors = choice.main ? [choice.main, ...playing] : playing
  const anchor = choice.pairId === undefined ? playing[0] : anchors.find(game => game.id === choice.pairId)
  const rolePicks = useMemo(() => {
    if (mode === 'main') return forRole(backlog, mode)
    if (mode === 'side') return forRole(backlog, mode, anchor)
  }, [backlog, mode, anchor, forRole])
  const [position, setPosition] = useState({forYou: 0, main: 0, side: 0, direction: -1})
  const [randomHand, setRandomHand] = useState<Hand>(() => ({cards: shuffle(backlog), turn: 0, direction: -1}))
  const hand = timed ? randomHand : mode === 'random' ? {...randomHand, cards: randomHand.cards.filter(game => !isDismissed(game))} : {
    turn: position[mode], direction: position.direction, cards: rolePicks?.map(item => item.game) ?? suggestions,
  }
  const from = hand.turn % (hand.cards.length || 1)
  const pick = hand.cards[from]
  const saved = timed ? plan : null
  const [planning, setPlanning] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const [hours, setHours] = useState(saved ? hoursValue(saved.budget) : '10')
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
  const [hidden, setHidden] = useState<Game>()

  useLayoutEffect(() => {
    if (pick) dialog?.current?.scrollTo(0, 0)
  }, [dialog, pick])

  function estimate(game: Game): Match | undefined {
    const value = gameEstimate(game, times?.[game.title], goal)
    if (value) return {game, minutes: value.minutes - (remaining ? game.minutes : 0), sourceId: value.sourceId}
  }

  const playable = timed && !pick ? games.filter(game => ['Playing', 'Paused', 'Backlog'].includes(game.status)) : []
  const pool = includeStarted ? playable : playable.filter(game => game.status === 'Backlog' && !game.minutes)
  const limit = Math.round(Number(hours) * 60)
  const today = localDate()
  const days = (Date.parse(deadline) - Date.parse(today)) / 86_400_000 + 1
  const invalid = !Number.isFinite(limit) || limit < 1 || limit > maxMinutes
  const tooShort = planning && limit > days * 1440
  const matches: Match[] = []
  let closest: Match | undefined
  let missing = 0
  let pastEstimate = false
  if (timed && times !== undefined) {
    for (const game of pool) {
      const match = estimate(game)
      if (!match) missing++
      else if (match.minutes <= 0) pastEstimate = true
      else if (match.minutes <= limit) matches.push(match)
      else if (!closest || match.minutes < closest.minutes) closest = match
    }
    matches.sort((a, b) => a.minutes - b.minutes)
  }
  const options = matches.map(match => match.game)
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

  function choose(games: Game[], first?: Game) {
    setError('')
    setRandomHand({cards: shuffle(games, first), turn: 0, direction: -1})
  }

  function reroll(direction: number) {
    setError('')
    if (mode === 'random') setRandomHand(nextHand(hand, direction))
    else setPosition({...position, [mode]: hand.turn + 1, direction})
  }

  function select(next: Choice['mode'], pairId = choice.pairId) {
    setError('')
    const main = mode === 'main' && pick ? pick : choice.main
    if (choice.main && pairId === choice.main.id) pairId = main?.id
    if (pairId !== choice.pairId) setPosition({...position, side: 0})
    setChoice({mode: next, main, pairId})
  }

  async function feedback(game: Game, hide: boolean) {
    setBusy(true)
    setError('')
    try {
      await (hide ? dismiss(game) : restore(game))
      setHidden(hide ? game : undefined)
    } catch {
      setError('Could not update your recommendations. Try again.')
    } finally { setBusy(false) }
  }

  function suggestChange() {
    if (closest && closest.minutes <= maxMinutes) return <>
      <p className="muted">{closest.game.title} needs about {duration(closest.minutes)}{remaining && closest.game.minutes ? ' more' : ''}.</p>
      {planning && closest.minutes > days * 1440 ? <p className="muted">Choose a later date to fit this game.</p> :
        <button className="btn" onClick={() => setHours(hoursValue(closest.minutes))}>Use {duration(closest.minutes)}</button>}
    </>
    if (pastEstimate) return <>
      <p className="muted">You’ve already played past the estimated time.</p>
      <button className="link" onClick={() => setRemaining(false)}>Use full estimates</button>
    </>
    if (goal !== 'main') return <button className="link" onClick={() => setGoal('main')}>Try main story instead</button>
    if (!missing) return <p className="muted">These games exceed the 10,000-hour limit.</p>
    return <>
      <p className="muted">Add a main story estimate in a game’s details to include it here.</p>
      {pool.length === 1 && <button className="link" onClick={() => edit(pool[0])}>Open game details</button>}
    </>
  }

  function timeResults() {
    if (!playable.length) return scoped ? <p className="muted">This list has no backlog or in-progress games. Try another list.</p>
      : <button className="link" onClick={add}>Add a game to your backlog</button>
    if (!pool.length) return <button className="link" onClick={() => setIncludeStarted(true)}>Include games in progress</button>
    if (invalid) return <p className="muted" role="alert">Enter between one minute and 10,000 hours.</p>
    if (tooShort) return <p className="muted" role="alert">Choose a later date or reduce the hours to fit {days === 1 ? 'one day' : days + ' days'}.</p>
    const planned = planning ? new Set(steps.map(step => step.id)) : null
    const shown = planned ? matches.filter(match => planned.has(match.game.id)) : matches
    const savedCount = shown.filter(match => !match.sourceId).length
    const source = <>
      {times === null && <p role="status" className="muted">
        HowLongToBeat is unavailable. <button className="link" onClick={retryTimes}>Try again</button>
      </p>}
      {shown.length > 0 && <p className="muted time-credit">
        {!savedCount ? 'HowLongToBeat estimates' : savedCount === shown.length ? 'Saved estimates' : 'Saved and HowLongToBeat estimates'}
        {missing > 0 && <span>{missing} without estimates</span>}
      </p>}
    </>
    if (!matches.length) return <>
      <p>{missing === pool.length ? 'No estimates for this goal.' : 'No games fit yet.'}</p>
      {suggestChange()}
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
      {source}
      <div className="picker-footer">
        {!!skipped.length && <button className="link" onClick={() => setSkipped([])}>Restore skipped games ({skipped.length})</button>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy || !steps.length} onClick={savePlan}>
          <Pin size={16}/>{saved ? 'Replace pinned plan' : 'Pin to library'}
        </button>
      </div>
    </>
    return (
      <>
        <div className="time-matches">
          {matches.slice(0, visible).map(({game, minutes, sourceId}) => (
            <div key={game.id} className="time-match">
              <button onClick={() => choose(options, game)}>
                <span className="mini"><Cover game={game}/></span>
                <span className="match-info">
                  <span className="game-title">{game.title}</span>
                  <span className="muted">{game.minutes > 0 ? duration(game.minutes) + ' played' : game.platform}</span>
                </span>
                <span className="time">{duration(minutes)}</span>
              </button>
              <TimeSource id={sourceId} title={game.title}/>
            </div>
          ))}
          {matches.length > visible && <MoreButton onClick={() => setVisible(visible + 40)}/>}
        </div>
        {source}
        <div className="picker-footer">
          <button className="btn primary" onClick={() => choose(options)}>
            <Dices size={17}/>Pick from {matches.length} {matches.length === 1 ? 'game' : 'games'}
          </button>
        </div>
      </>
    )
  }

  if (!pick && timed) {
    const settings = planning ? strategies[strategy] + ', ' + parallel + ' at once'
      : !includeStarted ? 'Unplayed only' : remaining ? 'Time left' : 'Full estimates'
    return (
      <div className="time-picker">
        <h2 id="dialog-title">Pick by time</h2>
        <div className="timed-content">
          <div className="time-controls">
            {source}
            <div className="pick-mode" role="group" aria-label="Pick mode">
              <button aria-pressed={planning} onClick={() => setPlanning(true)}>
                {planning && <ActiveMark group="pick-mode"/>}<Route size={16}/>Plan a route
              </button>
              <button aria-pressed={!planning} onClick={() => setPlanning(false)}>
                {!planning && <ActiveMark group="pick-mode"/>}<Dices size={16}/>One game
              </button>
            </div>
            <div className="field">
              <label htmlFor="hours-available">{planning ? 'Total hours available' : 'Hours available'}</label>
              <div className="hour-stepper">
                <button aria-label="One hour less" disabled={Number(hours) <= 1}
                  onClick={() => setHours(String(Number(hours) - 1))}><Minus size={16}/></button>
                <input id="hours-available" type="number" step="any" min="0" max="10000" inputMode="decimal"
                  required value={hours} onChange={event => setHours(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !planning && !invalid && !event.repeat && options.length) choose(options)
                  }}/>
                <button aria-label="One hour more" disabled={Number(hours) >= 10000}
                  onClick={() => setHours(String(Number(hours) + 1))}><Plus size={16}/></button>
              </div>
              <div className="presets" role="group" aria-label="Hours available">
                {[2,5,10,20,40].map(h => <button key={h} aria-pressed={h === Number(hours)}
                  onClick={() => setHours(String(h))}>{h}h</button>)}
              </div>
            </div>
            <div className="time-goal">
              {planning && <div className="field">Finish by
                <Deadline value={deadline} onChange={setDeadline}/>
              </div>}
              <div className="field">Goal
                <Dropdown label="Goal" value={goal} options={goalOptions} onChange={value => setGoal(value as Goal)}/>
              </div>
            </div>
            <button className="picker-options" aria-controls="picker-settings" aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}>
              <SlidersHorizontal size={15}/>Options<span>{settings}</span><ChevronDown size={15}/>
            </button>
            <div className="picker-settings" id="picker-settings">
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
          </div>
          <div className="time-results">{timeResults()}</div>
        </div>
      </div>
    )
  }

  if (!backlog.length && !pick) return (
    <div className="stack">
      <h2 id="dialog-title">{scoped ? 'No backlog games in this list' : 'Your backlog is empty'}</h2>
      {source}
      {!scoped && <button className="btn primary" onClick={add}>Add game</button>}
    </div>
  )

  const controls = <>
    <h2 id="dialog-title">{timed ? 'Fits your time' : 'Pick a game'}</h2>
    {source}
    {!timed && <div className="pick-mode" role="group" aria-label="Pick mode">
      {pickModes.map(({value, label}) => value === 'forYou' && !suggestions.length ? null :
        <button key={value} disabled={busy} aria-pressed={mode === value} onClick={() => select(value)}>
          {mode === value && <ActiveMark group="pick-mode"/>}{label}
        </button>)}
    </div>}
    {mode === 'side' && anchors.length > 0 && <div className="pick-pair">
      Pair with
      <Dropdown label="Pair with" disabled={busy} value={anchor?.id ?? ''} onChange={id => select('side', id)}
        options={[{value: '', label: 'No pairing'}, ...anchors.map(game => ({
          value: game.id, label: game.title, hint: game === choice.main ? 'Your pick' : 'Playing',
        }))]}/>
    </div>}
    {hidden && isDismissed(hidden) && <p className="muted" role="status">
      {hidden.title} hidden. <button className="link" disabled={busy} onClick={() => feedback(hidden, false)}>Undo</button>
    </p>}
  </>
  if (!pick) return <div className="stack pick-result">
    {controls}
    {error && <p className="error" role="alert">{error}</p>}
    <p className="muted" role="status">{mode === 'random' ? 'All games here are on hold. You can restore them in Discover.' : mode === 'side' && anchor
      ? 'No side game fits this pairing. Try another main game or choose “No pairing”.'
      : 'No matching games here. Try a different mode.'}</p>
  </div>

  const match = estimate(pick)
  const reason = mode === 'forYou' ? recommendation(pick)?.reason : rolePicks?.[from]?.reason
  const nextLabel = mode === 'random' ? 'Reroll' : 'Next'
  return (
    <div className="stack pick-result">
      {controls}
      <div className="pick">
        <PickDeck hand={hand} from={from} reroll={hand.cards.length > 1 && !busy ? reroll : undefined}/>
        <div className="pick-info" aria-live="polite" aria-atomic="true">
          <h3 title={pick.title} key={pick.id}>{pick.title}</h3>
          <p className="muted meta">
            <span className="row"><PlatformIcon platform={pick.platform}/>{pick.platform}</span>
            {pick.genre && <span>{pick.genre}</span>}
            {match && match.minutes > 0 ? <span className="row" title={goals[goal]}>
              <Clock3 size={14}/>{duration(match.minutes)} {remaining && pick.minutes > 0 ? 'left' : goals[goal].toLowerCase()}
            </span> : <span>{pick.minutes ? duration(pick.minutes) + ' played' : 'Unplayed'}</span>}
          </p>
          {reason && <p className="pick-reason">{reason}</p>}
        </div>
      </div>
      <div className="picker-footer">
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row pick-actions">
          {hand.cards.length > 1 && <button className="btn next-pick" disabled={busy}
            aria-label={nextLabel} title={nextLabel} onClick={() => reroll(-1)}>
            <RefreshCcw size={15}/><span>{nextLabel}</span>
          </button>}
          <button className="btn primary wide" disabled={busy} onClick={async () => {
            setBusy(true)
            try { await start(pick) }
            catch (err) { setError((err as Error).message); setBusy(false) }
          }}><Play size={15}/>{pick.status === 'Playing' ? 'Keep playing' : 'Mark as playing'}</button>
          <ActionMenu label="Game actions" className="btn square" disabled={busy} items={[
            {label: 'Game details', icon: <Info size={16}/>, onClick: () => edit(pick)},
            mode === 'main' && backlog.length > 1 && {
              label: 'Find a side game', icon: <ArrowRight size={16}/>, onClick: () => select('side', pick.id),
            },
            !timed && {label: 'Not interested', icon: <ThumbsDown size={16}/>,
              ariaLabel: 'Not interested in ' + pick.title, onClick: () => feedback(pick, true)},
            !!match?.sourceId && {label: 'HowLongToBeat', icon: <ExternalLink size={16}/>,
              href: 'https://howlongtobeat.com/game/' + match.sourceId},
          ]}/>
        </div>
        {timed && <button className="link" disabled={busy} onClick={() => choose([])}>Back to matches</button>}
      </div>
    </div>
  )
}
