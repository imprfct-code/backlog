import { useState, type SubmitEvent } from 'react'
import { Dices, Play, RefreshCcw } from 'lucide-react'
import type { Game } from '../shared'
import { duration, timeLeft } from './games'
import { Cover, PlatformIcon } from './ui'

type Props = {
  games: Game[]
  timed: boolean
  start: (game: Game) => Promise<void>
  edit: (game: Game) => void
  add: () => void
}

function draw(games: Game[]) {
  return games[Math.floor(Math.random() * games.length)]
}

export function Picker({games, timed, start, edit, add}: Props) {
  const backlog = games.filter(game => game.status === 'Backlog')
  const [pick, setPick] = useState<Game | undefined>(() => timed ? undefined : draw(backlog))
  const [hours, setHours] = useState('5')
  const [includeStarted, setIncludeStarted] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pool = timed && includeStarted
    ? games.filter(game => ['Playing', 'Paused', 'Backlog'].includes(game.status))
    : backlog
  const options = timed ? pool.filter(game => (timeLeft(game) ?? Infinity) <= Number(hours) * 60) : pool
  const unknown = pool.find(game => !timeLeft(game))

  if (!pick && timed) {
    function select(event: SubmitEvent<HTMLFormElement>) {
      event.preventDefault()
      setPick(draw(options))
    }
    return (
      <form className="stack" onSubmit={select}>
        <h2 id="dialog-title">Pick by time</h2>
        <p className="muted">How much time do you have to finish a game? We subtract time played from the estimated story length.</p>
        <div className="presets">
          {[2,5,10,20,40].map(h => <button type="button" key={h} className="btn" aria-pressed={h === Number(hours)}
            onClick={() => setHours(String(h))}>{h}h</button>)}
        </div>
        <label className="field">Hours available
          <input required type="number" step="0.1" min="0.1" max="100000" value={hours} onChange={e => setHours(e.target.value)}/>
        </label>
        <label className="row"><input type="checkbox" checked={includeStarted}
          onChange={e => setIncludeStarted(e.target.checked)}/>Include playing and paused games</label>
        {unknown && <p className="muted">We skip games with no time estimate left. <button className="link" type="button"
          onClick={() => edit(unknown)}>Edit {unknown.title}</button></p>}
        {pool.length === 0 && <button className="link" type="button" onClick={add}>Add a game to your backlog</button>}
        <button className="btn primary" disabled={!options.length}>
          <Dices size={18} />{options.length ? 'Pick from ' + options.length + (options.length === 1 ? ' game' : ' games') : 'No games fit this time'}
        </button>
      </form>
    )
  }
  if (!pick) return (
    <div className="stack">
      <h2 id="dialog-title">Your backlog is empty</h2>
      <p className="muted">Add a game with the Backlog status to get a random pick.</p>
      <button className="btn primary" onClick={add}>Add game</button>
    </div>
  )

  const remaining = timeLeft(pick)
  return (
    <div className="stack">
      <h2 id="dialog-title">{timed ? 'Fits your time' : 'Your random pick'}</h2>
      <div className="pick" key={pick.id} aria-live="polite">
        <div className="small-cover"><Cover game={pick}/></div>
        <div>
          <h3>{pick.title}</h3>
          <p className="muted row"><PlatformIcon platform={pick.platform}/>{pick.platform}{pick.genre && ' · ' + pick.genre}</p>
          {remaining && <p>About {duration(remaining)} left</p>}
          <button className="link" onClick={() => edit(pick)}>Game details</button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="row">
        {options.length > 1 && <button className="btn" disabled={busy}
          onClick={() => setPick(draw(options.filter(game => game.id !== pick.id)))}>
          <RefreshCcw size={15}/> Reroll
        </button>}
        <button className="btn primary wide" disabled={busy} onClick={async () => {
          setBusy(true)
          try { await start(pick) }
          catch (err) { setError((err as Error).message); setBusy(false) }
        }}><Play size={15}/>{pick.status === 'Playing' ? 'Keep playing' : 'Mark as playing'}</button>
      </div>
      {timed && <button className="link" onClick={() => setPick(undefined)}>Change time</button>}
    </div>
  )
}
