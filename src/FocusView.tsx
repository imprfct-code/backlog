import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Clock3, ExternalLink, Eye, Pencil } from 'lucide-react'
import type { Game, GameTimes } from '../shared'
import { duration } from './games'
import { Cover, GameStatus, PlatformIcon } from './ui'
import './focus.css'

type Props = {
  games: Game[]
  times: Record<string, GameTimes>
  edit: (game: Game) => void
  selecting: boolean
  renderGame: (game: Game) => ReactNode
}

export function FocusView({ games, times, edit, selecting, renderGame }: Props) {
  const [active, setActive] = useState<string>()
  const list = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  const index = Math.max(0, games.findIndex(game => game.id === active))
  const game = games[index]
  if (!game) return null
  const estimates = times[game.title]

  function preview(next: number) {
    setActive(games[next].id)
    const detail = panel.current
    if (!detail) return
    detail.scrollTop = 0
    if (getComputedStyle(detail).position === 'sticky') {
      list.current?.children[next].scrollIntoView({ block: 'nearest' })
    } else {
      detail.scrollIntoView({ block: 'nearest' })
    }
  }

  function navigate(event: KeyboardEvent, row: number) {
    const next = event.key === 'ArrowDown' ? row + 1 : event.key === 'ArrowUp' ? row - 1 : row
    if (next === row || !games[next]) return
    event.preventDefault()
    list.current?.children[next].querySelector<HTMLButtonElement>('.focus-preview')?.focus()
    preview(next)
  }

  return (
    <div className="focus-view">
      <aside className="focus-panel" ref={panel} id="focus-detail" aria-label="Game preview">
        <div className="focus-art" aria-hidden="true" key={game.id}>
          <div className="focus-backdrop"><Cover game={game}/></div>
          <div className="poster"><Cover game={game}/></div>
        </div>
        <div className="focus-info">
          <div className="focus-platform"><PlatformIcon platform={game.platform}/>{game.platform}{game.genre && ' · ' + game.genre}</div>
          <h2 aria-live="polite">{game.title}</h2>
          <div className="focus-progress">
            <GameStatus status={game.status}/>
            <span><Clock3 size={14}/>{duration(game.minutes)} played</span>
            {!!game.total && <span>{game.earned ?? 0} / {game.total} achievements</span>}
          </div>
        </div>
        <div className="focus-actions">
          <button className="icon-btn" aria-label="Previous game" disabled={!index} onClick={() => preview(index - 1)}>
            <ChevronLeft size={18}/>
          </button>
          <span>{index + 1} / {games.length}</span>
          <button className="icon-btn" aria-label="Next game" disabled={index === games.length - 1} onClick={() => preview(index + 1)}>
            <ChevronRight size={18}/>
          </button>
          <button className="btn" disabled={selecting} onClick={() => edit(game)}><Pencil size={14}/>Edit game</button>
        </div>
        {estimates && <div className="focus-lengths">
          <a href={'https://howlongtobeat.com/game/' + estimates.id} target="_blank" rel="noreferrer">
            HowLongToBeat <ExternalLink size={12}/>
          </a>
          <dl>
            <div><dt>Main story</dt><dd>{estimates.main ? duration(estimates.main) : '—'}</dd></div>
            <div><dt>Main + extras</dt><dd>{estimates.extra ? duration(estimates.extra) : '—'}</dd></div>
            <div><dt>Completionist</dt><dd>{estimates.complete ? duration(estimates.complete) : '—'}</dd></div>
          </dl>
        </div>}
        {game.notes && <div className="focus-notes">Notes<p>{game.notes}</p></div>}
      </aside>
      <div ref={list} className="games as-list focus-list">
        {games.map((item, row) => (
          <div key={item.id} className="focus-row" data-active={index === row}>
            {renderGame(item)}
            <button className="focus-preview" title="Preview game" aria-label={'Preview ' + item.title}
              aria-controls="focus-detail" aria-pressed={index === row} onClick={() => preview(row)} onKeyDown={event => navigate(event, row)}>
              <Eye size={16}/>
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
