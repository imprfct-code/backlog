import { useState } from 'react'
import { Dices, ExternalLink, Play, RefreshCcw } from 'lucide-react'
import type { Game, GameTimes } from '../shared'
import { duration } from './games'
import { Cover, PlatformIcon } from './ui'
import './picker.css'

type Props = {
  games: Game[]
  timed: boolean
  times: Record<string, GameTimes> | null | undefined
  retryTimes: () => void
  start: (game: Game) => Promise<void>
  edit: (game: Game) => void
  add: () => void
}

const goals = { main: 'Main Story', extra: 'Main + Extras', complete: 'Completionist' }
type Goal = keyof typeof goals

function draw(games: Game[], previous?: Game) {
  const pool = games.filter(game => game.id !== previous?.id)
  const deck = previous ? [previous] : []
  while (pool.length && deck.length < 4) {
    const index = Math.floor(Math.random() * pool.length)
    deck.unshift(...pool.splice(index, 1))
  }
  return deck
}

function Source({id, title}: {id: number, title: string}) {
  return (
    <a className="time-source" href={'https://howlongtobeat.com/game/' + id}
      aria-label={'View ' + title + ' on HowLongToBeat'} title="View on HowLongToBeat"
      target="_blank" rel="noreferrer"><ExternalLink size={15}/></a>
  )
}

export function Picker({games, timed, times, retryTimes, start, edit, add}: Props) {
  const backlog = games.filter(game => game.status === 'Backlog')
  const [deck, setDeck] = useState(() => timed ? [] : draw(backlog))
  const pick = deck[0]
  const [hours, setHours] = useState('5')
  const [goal, setGoal] = useState<Goal>('main')
  const [includeStarted, setIncludeStarted] = useState(true)
  const [remaining, setRemaining] = useState(true)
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
  const limit = Number(hours) * 60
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

  function choose(cards: Game[]) {
    setError('')
    setDeck(cards)
  }

  function timeResults() {
    if (!pool.length) return <button className="link" onClick={add}>Add a game to your backlog</button>
    if (times === undefined) return <p role="status" className="muted">Loading HowLongToBeat estimates…</p>
    if (times === null) return (
      <p role="alert" className="error">Couldn’t load HowLongToBeat estimates. <button className="link" onClick={retryTimes}>Try again</button></p>
    )
    return (
      <>
        <button className="btn primary" disabled={!matches.length} onClick={() => choose(draw(options))}>
          <Dices size={17}/>{matches.length ? 'Pick from ' + matches.length + (matches.length === 1 ? ' game' : ' games') : 'No games fit this time'}
        </button>
        {matches.length > 0 && <div className="time-matches">
          {matches.slice(0, visible).map(({game, minutes}) => (
            <div key={game.id} className="time-match">
              <button onClick={() => choose([game])}>
                <span className="mini"><Cover game={game}/></span>
                <span className="match-info">
                  <span className="game-title">{game.title}</span>
                  <span className="muted">{game.platform}{game.minutes > 0 && ' · ' + duration(game.minutes) + ' played'}</span>
                </span>
                <span className="time">{duration(minutes)}</span>
              </button>
              <Source id={times[game.title].id} title={game.title}/>
            </div>
          ))}
          {matches.length > visible && <button className="btn wide" onClick={() => setVisible(visible + 40)}>Show more</button>}
        </div>}
        <p className="muted">HowLongToBeat estimates. Some games have no times yet.
          {remaining && ' Time left accounts for time played.'}
          {missing > 0 && ' ' + missing + (missing === 1 ? ' game has' : ' games have') + ' no estimate for this goal.'}
          {pastEstimate && ' Games past their estimate only appear under Full length.'}</p>
      </>
    )
  }

  if (!pick && timed) {
    return (
      <div className="stack time-picker">
        <h2 id="dialog-title">Pick by time</h2>
        <div className="pair">
          <label className="field">Hours available
            <input type="number" step="any" min="0" required value={hours} onChange={e => setHours(e.target.value)}/>
          </label>
          <label className="field">Goal
            <select value={goal} onChange={e => setGoal(e.target.value as Goal)}>
              {Object.entries(goals).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
        </div>
        <div className="presets">
          {[2,5,10,20,40].map(h => <button key={h} className="btn" aria-pressed={h === Number(hours)}
            onClick={() => setHours(String(h))}>{h}h</button>)}
        </div>
        <div className="pair">
          <button className="btn" aria-pressed={remaining} onClick={() => setRemaining(true)}>Time left</button>
          <button className="btn" aria-pressed={!remaining} onClick={() => setRemaining(false)}>Full length</button>
        </div>
        <label className="row"><input type="checkbox" checked={includeStarted}
          onChange={e => setIncludeStarted(e.target.checked)}/>Include games in progress</label>
        {timeResults()}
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
    <div className="stack" key={pick.id}>
      <h2 id="dialog-title">{timed ? 'Fits your time' : 'Your random pick'}</h2>
      <div className={deck.length > 1 ? 'pick drawing' : 'pick'} aria-live="polite">
        <div className="pick-deck" aria-hidden="true">
          {deck.map(game => <div className="small-cover" key={game.id}><Cover game={game}/></div>)}
        </div>
        <div>
          <h3>{pick.title}</h3>
          <p className="muted row"><PlatformIcon platform={pick.platform}/>{pick.platform}{pick.genre && ' · ' + pick.genre}</p>
          {source && minutes !== null && minutes > 0 && <p className="row">
            <span>{goals[goal]}<br/>About {duration(minutes)} {remaining ? 'left' : 'total'}</span>
            <Source id={source.id} title={pick.title}/>
          </p>}
          <button className="link" onClick={() => edit(pick)}>Game details</button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row pick-actions">
        {options.length > 1 && <button className="btn" disabled={busy}
          onClick={() => choose(draw(options, pick))}>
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
