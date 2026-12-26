import { useState } from 'react'
import { Check, LibraryBig, Minus, Pencil, Pin, PinOff, Plus, Search, WandSparkles } from 'lucide-react'
import type { GameList, ListChange } from '../lists'
import { matchesTitle } from './games'
import { ListCovers } from './ListBar'
import { ListEditor } from './ListEditor'
import { setMembership } from './listGames'
import { Modal } from './ui'
import type { ListPanel, Lists } from './useLists'
import './list-dialog.css'

type Props = {
  lists: Lists
  panel: ListPanel
  notify: (message: string) => void
}

export default function ListDialog({lists, panel, notify}: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const close = () => lists.open(undefined)

  async function save(changes: ListChange[], done: () => void) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (changes.length) await lists.save(changes)
      done()
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <Modal labelledBy="list-dialog-title" close={() => { if (!busy) close() }}>
    <div className="list-dialog stack" aria-busy={busy}>
      {panel.type === 'edit' ? <ListEditor panel={panel} library={lists.library} busy={busy}
        save={list => save([list], () => {
          if (panel.list) close()
          else lists.select(list.id)
          notify(panel.list ? 'List updated' : list.name + ' created')
        })}
        remove={list => save([{id: list.id, version: list.version, remove: true}], () => {
          if (lists.active?.list.id === list.id) lists.select('')
          else close()
          notify(list.name + ' deleted')
        })}/> :
        <ListPicker lists={lists} panel={panel} busy={busy} save={save} notify={notify}/>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </Modal>
}

function ListPicker({lists, panel, busy, save, notify}: Omit<Props, 'panel'> & {
  panel: Exclude<ListPanel, {type: 'edit'}>
  busy: boolean
  save: (changes: ListChange[], done: () => void) => void
}) {
  const {views, active, open, select} = lists
  const games = panel.type === 'assign' ? panel.games : undefined
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Partial<Record<string, boolean>>>({})
  const [creating, setCreating] = useState(!views.length)
  const [name, setName] = useState('')
  const visible = views.filter(view => matchesTitle(view.list.name, search))
  const subject = games?.length === 1 ? games[0].title : games?.length + ' games selected'

  function choose(list: GameList, checked: boolean | 'mixed') {
    if (!games) return select(list.id)
    const next = {...selected}
    if (next[list.id] === undefined) next[list.id] = checked !== true
    else if (checked === 'mixed' && next[list.id]) next[list.id] = false
    else delete next[list.id]
    setSelected(next)
  }

  function apply() {
    if (panel.type !== 'assign') return
    const changes = views.filter(({list}) => selected[list.id] !== undefined)
      .map(({list}) => setMembership(list, panel.games, !!selected[list.id], lists.library))
    if (creating && name.trim()) changes.push({
      id: crypto.randomUUID(), version: 0, name: name.trim(), pinned: true,
      ids: panel.games.map(game => game.id), excluded: [],
    })
    save(changes, () => {
      open(undefined)
      panel.done?.()
      if (changes.length) notify('Lists updated')
    })
  }

  return <>
    <h2 id="list-dialog-title">{games ? 'Add to list' : 'Lists'}</h2>
    {games && <div className="row list-subject"><ListCovers games={games}/><span>{subject}</span></div>}
    {views.length > 4 && <label className="search">
      <Search size={16}/><input type="search" value={search} placeholder="Search lists" aria-label="Search lists"
        onChange={event => setSearch(event.target.value)}/>
    </label>}
    {!!views.length && <div className="list-results">
      {!games && !search && <button className="list-row" onClick={() => select('')} aria-pressed={!active}>
        <LibraryBig size={18}/>All games<small>{lists.library.games.length}</small>
      </button>}
      {visible.map(({list, games: members, beaten, finite}) => {
        const ids = games && new Set(members.map(game => game.id))
        const count = games?.filter(game => ids?.has(game.id)).length ?? 0
        const checked = count === 0 ? false : count === games?.length ? true : 'mixed'
        const pressed = games ? selected[list.id] ?? checked : active?.list === list
        return <div key={list.id} className="list-entry">
          <button className="list-row" aria-pressed={pressed} onClick={() => choose(list, checked)} disabled={busy}>
            <ListCovers games={members}/>
            <span className="list-label">{list.name}</span>
            {list.rules && <WandSparkles size={15} aria-label="Smart list"/>}
            <small>{!games && finite ? beaten + '/' + finite + ' beaten' : members.length}</small>
            {games && <span className="list-check">{pressed === 'mixed' ? <Minus size={14}/> : pressed && <Check size={14}/>}</span>}
          </button>
          {!games && <>
            <button className="icon-btn" disabled={busy} aria-label={'Edit ' + list.name} title="Edit list"
              onClick={() => open({type: 'edit', list})}><Pencil size={16}/></button>
            <button className="icon-btn" disabled={busy} aria-label={(list.pinned ? 'Unpin ' : 'Pin ') + list.name}
              title={list.pinned ? 'Unpin list' : 'Pin to library'} aria-pressed={list.pinned}
              onClick={() => save([{...list, pinned: !list.pinned}], () => notify(list.pinned ? 'List unpinned' : 'List pinned'))}>
              {list.pinned ? <PinOff size={16}/> : <Pin size={16}/>}
            </button>
          </>}
        </div>
      })}
      {!visible.length && <p className="muted">No matching lists</p>}
    </div>}
    {games && creating && <label className="field">New list
      <input value={name} maxLength={60} autoFocus placeholder="List name" onChange={event => setName(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && name.trim()) apply() }}/>
    </label>}
    <div className="row list-footer">
      {!games ? <button className="btn primary wide" disabled={busy} onClick={() => open({type: 'edit'})}>
        <Plus size={17}/>New list
      </button> : <>
        {!creating && <button className="row link" onClick={() => {setCreating(true); setName(search.trim().slice(0, 60))}}>
          <Plus size={16}/>New list
        </button>}
        {creating && views.length > 0 && <button className="link" onClick={() => setCreating(false)}>Cancel</button>}
        <button className="btn primary push" disabled={busy || (creating && !name.trim())} onClick={apply}>
          {creating ? 'Create list' : 'Done'}
        </button>
      </>}
    </div>
  </>
}
