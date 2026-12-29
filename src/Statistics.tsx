import { useEffect, useState } from 'react'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { statuses, type Game, type GameTimes } from '../shared'
import { duration, timeLeft } from './games'
import { Dropdown, PlatformSelect } from './Dropdown'
import { Skeleton } from './Skeleton'
import { YearInGames, type YearProps } from './YearInGames'
import type { LibraryQuery } from './navigation'
import { Cover, GameStatus, PlatformIcon } from './ui'
import './statistics.css'

type Props = YearProps & {
  times: Record<string, GameTimes> | null | undefined
  query: LibraryQuery
  edit: (game: Game) => void
  view: LibraryQuery['update']
}

export default function Statistics({games, times, query, edit, view, ...owner}: Props) {
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setToday(new Date())
    const timer = setTimeout(tick, Math.min(86_400_000,
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1) - Date.now()))
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [today])
  const current = today.getUTCFullYear()
  const next = current + 1
  const years = Array.from({length: next - 1970 + 1}, (_, i) => String(next - i))
  const selected = query.params.get('year') ?? (query.params.has('platform') ? 'all' : '')
  const year = years.includes(selected) ? Number(selected) : current
  const select = (value: string) => query.update({year: value, platform: ''})
  const period = <Dropdown label="Statistics period" className="stats-period"
    options={[{label: 'All time', value: 'all'}, ...years.map(value => ({
      value, label: value, hint: value === String(next) ? 'Year Challenge' : undefined,
    }))]}
    value={selected === 'all' ? 'all' : String(year)} onChange={select}/>
  if (selected !== 'all') return <YearInGames key={year} {...owner} games={games} year={year} period={period}
    openChallenge={year === current && today.getUTCMonth() === 11 ? () => select(String(next)) : undefined}
    monthCount={year > current ? 0 : year === current ? today.getUTCMonth() + 1 : 12}/>
  const platforms = [...new Set(games.map(game => game.platform))].sort()
  const platform = platforms.find(name => name === query.params.get('platform')) ?? ''
  const library = platform ? games.filter(game => game.platform === platform) : games
  const played = library.reduce((sum, game) => sum + game.minutes, 0)
  const finite = library.filter(game => game.status !== 'Continuous').length
  const beaten = library.filter(game => game.status === 'Beaten').length
  const achievements = library.reduce((sum, game) => sum + (game.earned ?? 0), 0)
  const top = library.filter(game => game.minutes).sort((a,b) => b.minutes - a.minutes).slice(0, 8)
  const pending = times === undefined ? Math.min(3, library.filter(game =>
    game.status === 'Backlog' || game.status === 'Playing' || game.status === 'Paused').length) : 0
  const closest = pending ? [] : library.flatMap(game => {
    const left = timeLeft(game, times?.[game.title])
    return left ? [{game, left}] : []
  }).sort((a,b) => a.left - b.left).slice(0, 3)

  return (
    <section className="stats">
      <div className="row stats-heading">
        <h1 className="section-title">Statistics</h1>{period}
        {platforms.length > 1 && <PlatformSelect label="Platform" choices={platforms} value={platform}
          onChange={platform => query.update({platform})}/>}
      </div>
      {!games.length ? <div className="empty stack">
        <h3>No games to count yet</h3>
        <button className="link" onClick={() => view({})}>Open library</button>
      </div> : <>
        <div className="game-panel score-strip">
          <p><strong>{library.length}</strong>Games</p>
          <p><strong>{duration(played)}</strong>Time played</p>
          <p title="Excludes continuous games"><strong>{finite ? Math.round(beaten * 100 / finite) + '%' : '—'}</strong>Beaten</p>
          <p><strong>{achievements}</strong>Achievements &amp; trophies</p>
        </div>
        <div className="charts">
          <div className="game-panel">
            <h2>By status</h2>
            {statuses.map(status => {
              const count = library.filter(game => game.status === status).length
              return <button key={status} className="chart-item" disabled={!count} data-status={status}
                onClick={() => view({status: status.toLowerCase(), platform})}>
                <GameStatus status={status}/>
                <span className="chart-track"><span style={{width: count / library.length * 100 + '%'}}/></span>
                {count}<ChevronRight size={15}/>
              </button>
            })}
            {(pending > 0 || closest.length > 0) && <section className="closest-games" data-pending={pending || undefined}>
              <div className="row">
                <h2>Shortest to finish</h2>
                <button className="row link" aria-label="View all by time left" onClick={() => view({sort: 'remaining', platform})}>View all <ArrowRight size={14}/></button>
              </div>
              {pending > 0 && <Skeleton view="rows"/>}
              {closest.map(({game, left}) => <button key={game.id} className="chart-game" onClick={() => edit(game)}>
                <span className="mini"><Cover game={game}/></span>
                <span className="chart-title">
                  <span className="game-title">{game.title}</span>
                  <span className="muted meta"><span>{game.platform}</span><span>{game.minutes ? duration(game.minutes) + ' played' : 'Unplayed'}</span></span>
                </span>
                <span className="time">~{duration(left)} left</span>
              </button>)}
            </section>}
          </div>
          <div className="game-panel">
            <div className="row">
              <h2>Most played</h2>
              {top.length > 0 && <button className="row link" aria-label="View all by time played" onClick={() => view({sort: 'playtime', platform})}>View all <ArrowRight size={14}/></button>}
            </div>
            {!top.length && <p className="muted">No playtime recorded</p>}
            {top.map((game, index) => <button key={game.id} className="chart-game ranked-game"
              data-rank={index < 3 ? index + 1 : undefined} onClick={() => edit(game)}>
              <span className="rank">{index + 1}</span>
              <span className="mini"><Cover game={game}/></span>
              <span className="chart-title">
                <span className="game-title">{game.title}</span>
                <span className="chart-track"><span style={{width: game.minutes / top[0].minutes * 100 + '%'}}/></span>
              </span>
              <span className="time"><PlatformIcon platform={game.platform}/>{duration(game.minutes)}</span>
            </button>)}
          </div>
        </div>
      </>}
    </section>
  )
}
