import { useRef, useState, type ReactNode } from 'react'
import { statuses, type Game, type Status } from '../shared'
import { GameStatus } from './ui'
import './board.css'

type Props = {
  games: Game[]
  renderGame: (game: Game) => ReactNode
  change: (ids: string[], status: Status) => Promise<void>
  selecting: boolean
}

export function Board({ games, renderGame, change, selecting }: Props) {
  const dragging = useRef<Game | null>(null)
  const [target, setTarget] = useState<Status>()

  function endDrag() {
    dragging.current = null
    setTarget(undefined)
  }

  return (
    <div className="board-scroll" role="region" aria-label="Games by status" tabIndex={0}>
      {statuses.map(status => {
        const column = games.filter(game => game.status === status)
        return (
          <section key={status} className="board-column" aria-label={status} data-over={target === status}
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
            <h3 className="board-heading"><GameStatus status={status}/><span>{column.length}</span></h3>
            {!column.length && <p className="board-empty">{target === status ? 'Drop here' : 'No games'}</p>}
            {column.map(game => (
              <div key={game.id} className="board-card" draggable={!selecting} onDragEnd={endDrag}
                onDragStart={event => {
                  if (selecting) return event.preventDefault()
                  dragging.current = game
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('application/x-backlog-game', game.id)
                }}>
                {renderGame(game)}
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
