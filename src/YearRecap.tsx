import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, Check, Clock3, Crown, Trophy } from 'lucide-react'
import { gameOfYear, type SharedYear, type YearGame } from '../year'
import { api } from './api'
import { duration } from './games'
import { GameLink } from './GameInfo'
import { Skeleton } from './Skeleton'
import { Cover } from './ui'
import './year.css'

export const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December']

function yearArt(year: number) {
  const scene = ['orbit', 'lanterns', 'aurora'][year % 3]
  return {backgroundImage: 'url(/backgrounds/' + scene + '.webp)'}
}

export function ChallengeBanner({year, goal, player, children}: {
  year: number, goal?: number | null, player?: ReactNode, children?: ReactNode
}) {
  return <header className="year-art year-challenge" style={yearArt(year)}>
    <h2>Year Challenge<strong>{year}</strong></h2>
    <img src="/challenge-cup.svg" className="challenge-cup" alt=""/>
    <div className="challenge-content">
      {goal && <p className="challenge-promise">
        {player ? <>{player} will finish</> : 'I’ll finish'} <b>{goal} {goal === 1 ? 'game' : 'games'}</b>
      </p>}
      {children}
      <p className="challenge-start">Starts January 1, {year} · 00:00 UTC</p>
    </div>
  </header>
}

function summarize(games: YearGame[], month?: number) {
  let minutes = 0
  let earned = 0
  let finished = 0
  const titles = games.flatMap(game => {
    if (month && !game.months[month]) return []
    const entries = month ? [game.months[month]] : Object.values(game.months)
    const time = entries.reduce((sum, entry) => sum + (entry.minutes ?? 0), 0)
    const unlocks = entries.reduce((sum, entry) => sum + (entry.earned ?? 0), 0)
    const beaten = entries.some(entry => entry.finished)
    minutes += time
    earned += unlocks
    if (beaten) finished++
    return [{game, time, unlocks, beaten, active: entries.length}]
  })
  titles.sort((a, b) => b.time - a.time || b.active - a.active || Number(b.beaten) - Number(a.beaten) || b.unlocks - a.unlocks)
  return {titles, minutes, earned, finished}
}

function GameShelf({summary, month}: {summary: ReturnType<typeof summarize>, month?: number}) {
  const [limit, setLimit] = useState(12)
  const [finished, setFinished] = useState(false)
  const titles = finished && summary.finished ? summary.titles.filter(item => item.beaten) : summary.titles
  return <section className="year-shelf">
    <div className="row">
      <h2>{month ? months[month - 1] : 'Games of the year'} <span>{titles.length}</span></h2>
      {summary.finished > 0 && <button className="row push" aria-pressed={finished}
        onClick={() => setFinished(!finished)}><Check size={16}/> Finished</button>}
    </div>
    {month && (summary.minutes > 0 || summary.earned > 0) && <p className="muted">
      {[summary.minutes ? duration(summary.minutes) + ' logged' : '', summary.earned ? summary.earned + ' achievements' : '']
        .filter(Boolean).join(' · ')}
    </p>}
    <div className="year-games">
      {titles.slice(0, limit).map(({game, time, beaten, unlocks}) =>
        <GameLink game={game} key={game.title} className="year-game">
          <span className="poster"><Cover game={game}/>
            {beaten && <span className="year-check" title="Finished"><Check size={15}/></span>}
          </span>
          <span className="game-title">{game.title}</span>
          <span className="time">
            {time > 0 && <><Clock3 size={13}/>{duration(time)}</>}
            {unlocks > 0 && <><Trophy size={13}/>{unlocks}</>}
          </span>
        </GameLink>)}
    </div>
    {titles.length > limit && <button className="btn more" onClick={() => setLimit(limit + 24)}>Show more games</button>}
  </section>
}

type RecapProps = {
  year: number
  games: YearGame[]
  username?: string
  published?: boolean
  goal?: number | null
  pick?: string | null
  choose?: () => void
  demo?: boolean
  actions?: ReactNode
}

export function YearRecap({year, games, username, published, goal, pick, choose, demo, actions}: RecapProps) {
  const [month, setMonth] = useState<number>()
  const full = useMemo(() => summarize(games), [games])
  const counts = useMemo(() => months.map((_, index) => games.filter(game => game.months[index + 1]).length), [games])
  const max = Math.max(...counts, 1)
  const active = counts.filter(Boolean).length
  const selected = month && counts[month - 1] ? month : undefined
  const favorite = gameOfYear(games, pick ?? null)
  const ranked = full.titles.map(item => item.game)
  const highlights = favorite ? [favorite, ...ranked.filter(game => game !== favorite)] : ranked
  const owner = username ? '@' + username + '’s' : demo ? 'Demo' : 'Your'

  return <article className="year-recap">
    <header className="year-art" style={yearArt(year)}>
      <h2>
        {published ? <a href={'/profile/' + username}>{owner}</a> : owner} year in games
        <strong>{year}</strong>
      </h2>
      {!!games.length && <>
        <div className="year-covers" data-count={highlights.length}>
          {highlights.slice(0, 3).map(game => <GameLink key={game.title} className="poster" game={game}><Cover game={game}/></GameLink>)}
          {choose ? <button className="year-award" onClick={choose} title={favorite?.title}
            aria-label={favorite ? 'Change game of the year' : 'Pick game of the year'}>
            <Crown size={15}/>{favorite ? 'Game of the year' : 'Pick game of the year'}
          </button> : favorite && <span className="year-award" title={favorite.title}><Crown size={15}/>Game of the year</span>}
        </div>
        <div className="year-totals">
          <p><b>{games.length}</b>Games played</p>
          <p><b>{full.finished}</b>Finished</p>
          {full.minutes > 0 ? <p><b>{duration(full.minutes)}</b>Time logged</p> : <p><b>{active}</b>Active months</p>}
          {full.earned > 0 && <p><b>{full.earned}</b>Achievements</p>}
        </div>
      </>}
    </header>

    {(goal || actions) && <div className="year-progress">
      {goal && <div className="year-goal">
        <div className="row">
          {full.finished >= goal ? <img src="/challenge-cup.svg" width={26} alt=""/> : <Trophy size={19}/>}
          <strong>Year Challenge</strong>
          <span className="push">{full.finished >= goal ? 'Goal reached!' : goal - full.finished + ' to go'}</span>
        </div>
        <progress aria-label="Year Challenge" value={Math.min(full.finished, goal)} max={goal}/>
        <p>{full.finished} of {goal} {goal === 1 ? 'game' : 'games'} finished</p>
      </div>}
      {actions}
    </div>}

    {games.length ? <>
      <section className="year-activity">
        <div className="row">
          <h2>Games by month</h2>
          {selected && <button className="link push" onClick={() => setMonth(undefined)}>Full year</button>}
        </div>
        <div className="year-months">
          {counts.map((value, i) => <button key={months[i]} aria-pressed={selected === i + 1}
            disabled={!value} aria-label={months[i] + ', ' + value + (value === 1 ? ' game' : ' games')}
            onClick={() => setMonth(selected === i + 1 ? undefined : i + 1)}>
            <span>{value || ''}</span>
            <i style={{height: value / max * 64 + '%'}}/>
            {months[i].slice(0, 3)}
          </button>)}
        </div>
      </section>
      <GameShelf key={selected ?? 'year'} summary={selected ? summarize(games, selected) : full} month={selected}/>
    </> : <div className="year-empty">
      <h3>No activity recorded in {year}</h3>
      {!username && <p className="muted">Log playtime in your library or add a finish for this year.</p>}
    </div>}
    {!!games.length && <p className="muted year-note">Dates use UTC. Imports start with the last known play date.
      Only logged sessions and changes since import count toward time and achievements.</p>}
  </article>
}

export function PublicYear({id}: {id: string}) {
  const [recap, setRecap] = useState<SharedYear>()
  const [error, setError] = useState('')
  useEffect(() => {
    api<SharedYear>('/api/public/years/' + encodeURIComponent(id)).then(setRecap)
      .catch(reason => setError(reason.message))
  }, [id])
  return <main className="shared-year">
    <div className="row">
      <a className="brand" href="/"><img src="/mark.svg" width={32} alt=""/>backlog</a>
      <a className="row link push" href="/statistics">Your year <ArrowRight size={16}/></a>
    </div>
    {recap && recap.year > new Date().getUTCFullYear() ? <ChallengeBanner year={recap.year} goal={recap.goal}
      player={recap.published ? <a href={'/profile/' + recap.username}>@{recap.username}</a> : '@' + recap.username}/>
      : recap ? <YearRecap {...recap}/> : error ? <div className="empty stack" role="alert">
      <h2>{error}</h2><button className="btn" onClick={() => location.reload()}>Try again</button>
    </div> : <Skeleton view="Statistics"/>}
  </main>
}
