import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Game } from '../shared'
import { Cover, PlatformIcon, tiltCover } from './ui'
import './shelves.css'

type Props = {
  games: Game[]
  edit: (game: Game) => void
}

function GameRow({title, games, edit, children}: Props & {title: string, children?: ReactNode}) {
  const rail = useRef<HTMLDivElement>(null)
  const [back, setBack] = useState(false)
  const [forward, setForward] = useState(false)
  const [limit, setLimit] = useState(24)

  function measure() {
    const row = rail.current!
    setBack(row.scrollLeft > 1)
    setForward(row.scrollLeft + row.clientWidth < row.scrollWidth - 1)
    if (row.scrollLeft + row.clientWidth * 2 >= row.scrollWidth && limit < games.length) setLimit(limit + 24)
  }

  useEffect(() => {
    const observer = new ResizeObserver(measure)
    observer.observe(rail.current!)
    return () => observer.disconnect()
  }, [games.length, limit])

  function scroll(direction: number) {
    const row = rail.current!
    row.scrollBy({left: direction * row.clientWidth})
  }

  return <section className="game-row" aria-label={title}>
    <header>
      <h2>{title}</h2>
      {children}
    </header>
    <div className="row-track">
      <div className="shelf" ref={rail} onScroll={measure}>
        {games.slice(0, limit).map(game =>
          <button className="game-open" key={game.id} onClick={() => edit(game)}
            title={game.title + ' · ' + game.platform} aria-label={'Open ' + game.title + ' on ' + game.platform}>
            <span className="poster" onPointerMove={tiltCover}><Cover game={game}/></span>
            <span className="title-line">
              <span className="game-title">{game.title}</span>
              <span className="platform"><PlatformIcon platform={game.platform}/></span>
            </span>
          </button>
        )}
      </div>
      {back && <button className="row-arrow previous" onClick={() => scroll(-1)} aria-label={'Previous games in ' + title}>
        <ChevronLeft size={21}/>
      </button>}
      {forward && <button className="row-arrow next" onClick={() => scroll(1)} aria-label={'More games in ' + title}>
        <ChevronRight size={21}/>
      </button>}
    </div>
  </section>
}

export function Shelves({games, edit, children, featured}: Props & {children: ReactNode, featured?: Game}) {
  const rest = games.filter(game => game !== featured)
  const rows = [
    {title: 'Play next', games: rest.filter(game => game.status === 'Backlog')},
    {title: 'Jump back in', games: rest.filter(game => game.status === 'Paused' || game.status === 'Continuous')
      .sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))},
    {title: 'Finished', games: rest.filter(game => game.status === 'Beaten')},
  ].filter(row => row.games.length)
  if (!rows.length) rows.push({title: 'My games', games})
  return rows.map(({title, games}, index) =>
    <GameRow key={title} title={title} games={games} edit={edit}>{index === 0 && children}</GameRow>)
}
