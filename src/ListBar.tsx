import { useEffect, useRef } from 'react'
import { ArrowLeft, ChevronDown, Layers, LibraryBig, ListPlus, Pencil, Plus, WandSparkles } from 'lucide-react'
import type { Game } from '../shared'
import type { ListRules } from '../lists'
import { Cover } from './ui'
import type { Lists } from './useLists'
import './lists.css'

export function ListCovers({games}: {games: Game[]}) {
  if (!games.length) return <Layers size={17}/>
  return <span className="list-covers" aria-hidden="true">
    {games.slice(0, 3).map(game => <span className="mini" key={game.id}><Cover game={game}/></span>)}
  </span>
}

export function ListsButton({lists}: {lists: Lists}) {
  return <button className="tool lists-button" aria-haspopup="dialog"
    onClick={() => lists.open(lists.views.length ? {type: 'browse'} : {type: 'edit'})}>
    <Layers size={16}/>Lists<ChevronDown size={14}/>
  </button>
}

export function ListBar({lists, filters, visible}: {lists: Lists, filters?: ListRules, visible: Game[]}) {
  const {active, views, open, select} = lists
  const rail = useRef<HTMLDivElement>(null)
  const shown = views.filter(view => view.list.pinned || view === active)
  const canSave = filters && !active

  useEffect(() => {
    const bar = rail.current
    const item = bar?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (bar && item) bar.scrollLeft = item.offsetLeft - (bar.clientWidth - item.offsetWidth) / 2
  }, [active?.list.id, shown.length])

  if (!shown.length && !canSave) return null
  return <div className="list-bar" data-active={!!active}>
    <div className="list-pins" ref={rail} role="group" aria-label="Library lists">
      {!!shown.length && <button className="all-games" aria-label="All games" title="All games" aria-pressed={!active} onClick={() => select('')}>
        {active ? <ArrowLeft size={16}/> : <LibraryBig size={16}/>}<span>All games</span>
      </button>}
      {!shown.length && !!visible.length && <button className="clear-list-filters" onClick={() => select('')}>Clear filters</button>}
      {shown.map(view => <button key={view.list.id} aria-pressed={active === view} title={view.list.name}
        onClick={() => select(view.list.id)}>
        <ListCovers games={view.games}/>
        <span className="list-name">{view.list.name}</span>
        {view.list.rules && <WandSparkles size={13} aria-label="Smart list"/>}
        <small>{view.games.length}</small>
      </button>)}
    </div>
    {active ? <>
      {!!active.finite && <div className="list-progress" title="Excludes continuous games">
        <progress value={active.beaten} max={active.finite} aria-label="List progress"/>
        <span>{active.beaten} of {active.finite} beaten</span>
      </div>}
      <button className="tool" aria-label="Edit list" title="Edit list" onClick={() => open({type: 'edit', list: active.list})}>
        <Pencil size={15}/><span>Edit list</span>
      </button>
      <button className="tool" aria-label="Add games to list" title="Add games to list"
        onClick={() => open({type: 'edit', list: active.list, chooseGames: true})}>
        <ListPlus size={17}/><span>Add games</span>
      </button>
    </> : canSave ? <button className="tool save-list" onClick={() => open({type: 'edit', rules: filters, ids: visible.map(game => game.id)})}>
      <ListPlus size={17}/>Save as list
    </button> : <button className="tool" aria-label="New list" title="New list" onClick={() => open({type: 'edit'})}>
      <Plus size={16}/><span>New list</span>
    </button>}
  </div>
}
