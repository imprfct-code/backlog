import * as motion from 'motion/react-m'
import { useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { statuses, type Game, type Status } from '../shared'
import { GameStatus } from './ui'
import './board.css'

type Props = {
  games: Game[]
  scope: Status | 'All'
  renderGame: (game: Game, index: number) => ReactNode
  change: (ids: string[], status: Status) => Promise<void>
  selecting: boolean
}

export function Board({ games, scope, renderGame, change, selecting }: Props) {
  const board = useRef<HTMLDivElement>(null)
  const dragging = useRef<Game | null>(null)
  const [target, setTarget] = useState<Status>()

  function showColumn(index: number) {
    const column = board.current?.children[index]
    if (!(column instanceof HTMLElement)) return
    column.focus({preventScroll: true})
    board.current?.scrollTo({left: column.offsetLeft})
  }

  function endDrag() {
    dragging.current = null
    setTarget(undefined)
  }

  return (
    <motion.div ref={board} layoutScroll className="board-scroll" data-filtered={scope !== 'All'} role="region" aria-label="Games by status" tabIndex={0}>
      {(scope === 'All' ? statuses : [scope]).map((status, index) => {
        const column = games.filter(game => game.status === status)
        const previous = statuses[index - 1]
        const next = statuses[index + 1]
        return (
          <section key={status} className="board-column" aria-label={status} tabIndex={-1} data-over={target === status}
            onDragOver={event => {
              if (selecting || !dragging.current || dragging.current.status === status) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              setTarget(status)
            }}
            onDragLeave={event => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(undefined)
            }}
            onDrop={event => {
              event.preventDefault()
              const game = dragging.current
              endDrag()
              if (!selecting && game && game.status !== status) void change([game.id], status)
            }}>
            <header className="board-heading">
              <h3><GameStatus status={status}/><span>{column.length}</span></h3>
              {scope === 'All' && <div className="board-nav">
                <button className="icon-btn" disabled={!previous} aria-label={previous ? 'Show ' + previous : 'Previous status'}
                  onClick={() => showColumn(index - 1)}><ChevronLeft size={19}/></button>
                <button className="icon-btn" disabled={!next} aria-label={next ? 'Show ' + next : 'Next status'}
                  onClick={() => showColumn(index + 1)}><ChevronRight size={19}/></button>
              </div>}
            </header>
            <motion.div layoutScroll className="board-cards">
              {!column.length && <p className="board-empty">{target === status ? 'Drop here' : 'No games'}</p>}
              {column.map((game, index) => (
                <div key={game.id} className="board-card" draggable={!selecting && scope === 'All'} onDragEnd={endDrag}
                  onDragStart={event => {
                    if (selecting) return event.preventDefault()
                    dragging.current = game
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('application/x-backlog-game', game.id)
                  }}>
                  {renderGame(game, index)}
                </div>
              ))}
            </motion.div>
          </section>
        )
      })}
    </motion.div>
  )
}
