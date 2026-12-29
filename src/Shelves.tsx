import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Game } from '../shared'
import { useRecommendations } from './Recommendations'
import { PixelIcon } from './PixelIcon'
import { Cover, PlatformIcon, tiltCover } from './ui'
import './shelves.css'

type Props = {
  games: Game[]
  edit: (game: Game) => void
}

export function GameSlot({game, board, children}: {game: Game, board?: boolean, children?: ReactNode}) {
  const art = <span className="poster"><Cover game={game}/>{children}</span>
  return board ? art : <span className="game-slot" onPointerMove={tiltCover}>{art}</span>
}

export function navigateShelf(event: KeyboardEvent<HTMLDivElement>) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const current = event.target
  if (!(current instanceof HTMLButtonElement) || !current.classList.contains('game-open')) return
  const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
  const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
  if (!dx && !dy) return

  const shelf = event.currentTarget
  const row = shelf.closest('.game-row')
  let next: HTMLButtonElement | undefined
  if (row && dy) {
    const other = dy > 0 ? row.nextElementSibling : row.previousElementSibling
    if (!other?.classList.contains('game-row')) return
    // Shelves scroll independently, so preserve the cursor's screen position.
    const x = current.getBoundingClientRect().left
    let distance = Infinity
    for (const game of other.querySelectorAll<HTMLButtonElement>('.game-open')) {
      const gap = Math.abs(game.getBoundingClientRect().left - x)
      if (gap < distance) {
        next = game
        distance = gap
      }
    }
  } else {
    const games = [...shelf.querySelectorAll<HTMLButtonElement>('.game-open')]
    const index = games.indexOf(current)
    const columns = row ? games.length : getComputedStyle(shelf).gridTemplateColumns.split(' ').length
    const column = index % columns + dx
    if (column < 0 || column >= columns) return
    next = games[index + dx + dy * columns]
  }
  if (!next) return
  event.preventDefault()
  next.focus({preventScroll: true})
  next.scrollIntoView({block: 'nearest', inline: 'nearest'})
}

function GameRow({title, games, edit, children}: Props & {title: string, children?: ReactNode}) {
  const rail = useRef<HTMLDivElement>(null)
  const [back, setBack] = useState(false)
  const [forward, setForward] = useState(false)
  const [limit, setLimit] = useState(24)

  function measure() {
    const row = rail.current
    if (!row) return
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
      <div className="shelf" ref={rail} onScroll={measure} onKeyDown={navigateShelf}>
        {games.slice(0, limit).map(game =>
          <button className="game-open" key={game.id} onClick={() => edit(game)}
            title={game.title + ' on ' + game.platform} aria-label={'Open ' + game.title + ' on ' + game.platform}>
            <GameSlot game={game}/>
            <span className="title-line">
              <span className="game-title">{game.title}</span>
              <span className="platform"><PlatformIcon platform={game.platform}/></span>
            </span>
          </button>
        )}
      </div>
      {back && <button className="row-arrow previous" onClick={() => scroll(-1)} aria-label={'Previous games in ' + title}>
        <PixelIcon name="cursor" size={22}/>
      </button>}
      {forward && <button className="row-arrow next" onClick={() => scroll(1)} aria-label={'More games in ' + title}>
        <PixelIcon name="cursor" size={22}/>
      </button>}
    </div>
  </section>
}

export function Shelves({games, edit, children, featured}: Props & {children: ReactNode, featured?: Game}) {
  const {personalized, byRecommendation, isDismissed} = useRecommendations()
  const rest = games.filter(game => game !== featured)
  const backlog = rest.filter(game => game.status === 'Backlog' && !isDismissed(game))
  if (personalized) backlog.sort(byRecommendation)
  const rows = [
    {title: 'Play next', games: backlog},
    {title: 'Jump back in', games: rest.filter(game => game.status === 'Paused' || game.status === 'Continuous')
      .sort((a,b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))},
    {title: 'Finished', games: rest.filter(game => game.status === 'Beaten')},
  ].filter(row => row.games.length)
  if (!rows.length) rows.push({title: 'My games', games})
  return rows.map(({title, games}, index) =>
    <GameRow key={title} title={title} games={games} edit={edit}>{index === 0 && children}</GameRow>)
}
