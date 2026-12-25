import { ArrowRight, Bookmark, Dices, Hourglass, Layers, Plus, Search, X } from 'lucide-react'
import { catalog } from '../catalog'
import type { CatalogGame, Game } from '../shared'
import { Cover, PlatformIcon } from './ui'
import './quick-start.css'

type Props = {
  games: Game[]
  open: (dialog: 'import' | 'playstation' | 'random' | 'time') => void
  navigate: (page: 'Tier list' | 'Wishlist') => void
  dismiss: () => void
}

export function QuickStart({games, open, navigate, dismiss}: Props) {
  const empty = !games.length
  const backlog = games.filter(game => game.status === 'Backlog')
  const playable = backlog.length > 0 || games.some(game => game.status === 'Playing' || game.status === 'Paused')
  const covers = (backlog.length ? backlog : games).filter(game => game.cover).slice(0, 3)

  return (
    <section className="quick-start" aria-label="Quick start">
      {covers.length > 0 && <div className="guide-cases" aria-hidden="true">
        {covers.map(game => <span className="case poster" key={game.id}><Cover game={game}/></span>)}
      </div>}
      <div className="guide-copy" key={empty ? 'start' : 'play'}>
        <div className="guide-heading">
          <span className="feature-label">{empty ? 'Welcome to backlog' : 'Quick start'}</span>
          <button onClick={dismiss}>{empty ? 'Skip intro' : 'Close guide'}<X size={14}/></button>
        </div>
        {empty ? <>
          <h1>Build your library</h1>
          <p>Import your games and playtime. We’ll sort them by activity. You can change any status later.</p>
          <div className="guide-actions">
            <button className="btn primary" onClick={() => open('import')}>
              <span aria-hidden="true"><PlatformIcon platform="Steam"/></span>Import from Steam
            </button>
            <button className="btn" onClick={() => open('playstation')}>
              <span aria-hidden="true"><PlatformIcon platform="PSN"/></span>PlayStation
            </button>
          </div>
        </> : <>
          <h1>{playable ? 'What to play next?' : 'Rank your games'}</h1>
          <p>{playable
            ? 'Set a deadline and a time budget to plan up to three games at once. Mark a game as Playing to keep it here.'
            : 'Drag games into tiers and share the list with friends, or save your next game to your wishlist.'}</p>
          <div className="guide-actions">
            {playable && <button className="btn primary" onClick={() => open('time')}><Hourglass size={16}/>Pick by time</button>}
            {backlog.length > 0 && <button className="btn" onClick={() => open('random')}><Dices size={16}/>Random pick</button>}
            <button className={playable ? 'choose' : 'btn primary'} onClick={() => navigate('Tier list')}><Layers size={16}/>Tier list</button>
            {!playable && <button className="btn" onClick={() => navigate('Wishlist')}><Bookmark size={16}/>Wishlist</button>}
          </div>
        </>}
      </div>
    </section>
  )
}

type StarterProps = {
  hidden: number[]
  add: (game?: CatalogGame) => void
  wishlist: () => void
}

export function StarterShelf({hidden, add, wishlist}: StarterProps) {
  const choices = catalog.filter(game => !hidden.includes(game.appId)).slice(0, 4)
  return (
    <section className="starter-shelf">
      <div className="row">
        <h2>Add by title</h2>
        <button className="btn push" onClick={() => add()}><Search size={16}/>Find a game</button>
      </div>
      {choices.length > 0 && <div className="starter-games">
        {choices.map(game => (
          <button key={game.appId} onClick={() => add(game)} aria-label={'Add ' + game.title + ' to library'}>
            <span className="poster"><Cover game={game}/></span>
            <strong>{game.title}</strong>
            <span><Plus size={14}/>Add game</span>
          </button>
        ))}
      </div>}
      <p>Don’t own it yet? <button className="link" onClick={wishlist}>Save it to your wishlist <ArrowRight size={14}/></button></p>
    </section>
  )
}
