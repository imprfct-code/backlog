import { Skeleton } from './Skeleton'
import { useContext, useMemo, useState } from 'react'
import { Autocomplete } from '@base-ui/react/autocomplete'
import { ArrowLeft, ArrowDown, ArrowUp, Check, ChevronRight, GripVertical, ListOrdered, Pin, Search, Trash2, WandSparkles, X } from 'lucide-react'
import type { GameList, ListRules } from '../lists'
import { platforms, statuses, type Game, type Platform, type Status } from '../shared'
import { Dropdown, PlatformSelect } from './Dropdown'
import { matchesTitle } from './games'
import { ListCovers } from './ListBar'
import { initials, listDataNotice, listGames, seriesByInitials, seriesOptions, setMembership, tagOptions, type ListLibrary } from './listGames'
import { Cover, DialogContainer, PlatformIcon } from './ui'
import type { ListPanel } from './useLists'

type Props = {
  panel: Extract<ListPanel, {type: 'edit'}>
  library: ListLibrary
  busy: boolean
  save: (list: GameList) => void
  remove: (list: GameList) => void
}

type Preset = {name: string, rules: ListRules}
const presets: Preset[] = [
  {name: 'FPS', rules: {tag: 'FPS'}},
  {name: 'RPG', rules: {tag: 'RPG'}},
  {name: 'Co-op', rules: {tag: 'Co-op'}},
  {name: 'Short games', rules: {hoursLeft: 5}},
  {name: 'Almost there', rules: {achievements: 80}},
]

function hasRules(rules: ListRules) {
  return !!(rules.title?.trim() || rules.tag?.trim() || rules.platform || rules.status ||
    rules.favorites || rules.hoursLeft || rules.achievements)
}

function suggestions(name: string, games: Game[], tags: string[]): Preset[] {
  const key = name.trim().toLowerCase()
  if (key.length < 2) return []
  const preset = presets.find(preset => preset.name.toLowerCase() === key)
  if (preset) return [preset]
  const tag = tags.find(tag => tag.toLowerCase() === key)
  if (tag) return [{name: tag, rules: {tag}}]
  const titles = seriesByInitials(games, key)
  if (!titles.length && games.some(game => matchesTitle(game.title, name))) titles.push(name.trim())
  return titles.map(title => ({name: title, rules: {title}}))
}

export function ListEditor({panel, library, busy, save, remove}: Props) {
  const original = panel.list
  const [draft, setDraft] = useState<GameList>(() => original ?? {
    id: crypto.randomUUID(), version: 0, pinned: true,
    name: (panel.rules?.title || panel.rules?.tag || panel.rules?.status || panel.rules?.platform || '').slice(0, 60),
    ids: panel.rules ? [] : panel.ids ?? [], rules: panel.rules, excluded: [],
  })
  const [review, setReview] = useState(!!panel.chooseGames)
  const [otherMode, setOtherMode] = useState<Pick<GameList, 'ids' | 'rules' | 'excluded'>>()
  const [deleting, setDeleting] = useState(false)
  const tags = useMemo(() => tagOptions(library), [library])
  const choices = useMemo(() => {
    if (original?.rules || panel.rules || (draft.rules && Object.keys(draft.rules).length)) return []
    return suggestions(draft.name, library.games, tags)
  }, [original, panel.rules, draft.name, draft.rules, library.games, tags])
  const suggestion = choices.length === 1 ? choices[0].rules : undefined
  const rules = draft.rules && (suggestion ?? draft.rules)
  const members = useMemo(() => listGames({...draft, rules}, library), [draft, rules, library])
  const predicted = !rules && !otherMode?.rules && !draft.ids.length && suggestion
    ? listGames({...draft, rules: suggestion}, library).length : 0
  const exceptions = rules ? draft.ids.length + draft.excluded.length : 0
  const dataNotice = listDataNotice(rules, library)
  const hours = rules?.hoursLeft
  const progress = rules?.achievements
  const invalidHours = hours !== undefined && (hours <= 0 || hours > 100_000)
  const invalidProgress = progress !== undefined && (!Number.isInteger(progress) || progress < 1 || progress > 100)
  const ready = draft.name.trim() && (!rules || hasRules(rules)) && !invalidHours && !invalidProgress

  function switchMode() {
    let next = otherMode
    if (!next && rules) {
      const snapshot = rules === panel.rules && !exceptions ? panel.ids : undefined
      const hidden = draft.ids.filter(id => !library.byId.has(id))
      next = {rules: undefined, ids: snapshot ?? [...members.map(game => game.id), ...hidden], excluded: []}
    }
    setOtherMode({rules: draft.rules, ids: draft.ids, excluded: draft.excluded})
    setDraft(next ? {...draft, ...next} : {...draft, rules: {}})
    setReview(false)
  }

  function submit() {
    if (!ready || busy) return
    const trimmed = rules && {...rules, title: rules.title?.trim() || undefined, tag: rules.tag?.trim() || undefined}
    save({...draft, name: draft.name.trim(), rules: trimmed})
  }

  if (deleting && original) return <>
    <h2 id="list-dialog-title">Delete list?</h2>
    <p>Delete “{original.name}”? All games will stay in your library.</p>
    <div className="pair">
      <button className="btn" disabled={busy} autoFocus onClick={() => setDeleting(false)}>Cancel</button>
      <button className="btn danger" disabled={busy} onClick={() => remove(original)}>Delete list</button>
    </div>
  </>

  return <>
    <h2 id="list-dialog-title">{original ? 'Edit list' : 'New list'}</h2>
    <div className="row list-name-field">
      <input aria-label="List name" placeholder="List name" maxLength={60} value={draft.name} autoFocus={!original}
        onChange={event => setDraft({...draft, name: event.target.value})}
        onKeyDown={event => {if (event.key === 'Enter' && !event.nativeEvent.isComposing) submit()}}/>
      <button type="button" className="btn" aria-pressed={draft.pinned} aria-label="Pin to library" title="Pin to library"
        onClick={() => setDraft({...draft, pinned: !draft.pinned})}>
        <Pin size={16}/>{draft.pinned ? 'Pinned' : 'Pin'}
      </button>
    </div>
    {!panel.chooseGames && <div className="store-picker" role="group" aria-label="List type">
      <button aria-pressed={!rules} onClick={rules ? switchMode : undefined}><ListOrdered size={16}/>Manual</button>
      <button aria-label="Smart" aria-pressed={!!rules} onClick={rules ? () => setReview(false) : switchMode}>
        <WandSparkles size={16}/>Smart{predicted > 0 && ' (' + predicted + ')'}
      </button>
    </div>}
    {original?.rules && !rules && <p className="muted">Saving keeps the current games and stops automatic updates.</p>}
    {rules && !review ? <>
      {!hasRules(rules) && <div className="rule-presets">
        {(choices.length > 1 ? choices.slice(0, 6) : presets).map(preset => <button key={preset.name} onClick={() => setDraft({
          ...draft, name: draft.name.trim() || preset.name, rules: preset.rules,
        })}>{preset.name}</button>)}
      </div>}
      <RuleFields rules={rules} tags={tags} games={library.games} change={changes => setDraft({...draft, rules: {...rules, ...changes}})}/>
      {invalidHours && <p className="error" role="alert">Enter more than 0 and up to 100,000 hours.</p>}
      {invalidProgress && <p className="error" role="alert">Enter a whole percentage from 1 to 100.</p>}
      {dataNotice === null ? <Skeleton view="lines"/> : dataNotice && <p className="muted" role="status">{dataNotice}</p>}
      <button className="list-preview" disabled={!hasRules(rules)} onClick={() => setReview(true)}>
        <ListCovers games={members}/>
        <span aria-live="polite">
          <strong>{members.length} {members.length === 1 ? 'game' : 'games'}</strong>
          <small>{!hasRules(rules) ? 'Set a rule to start' : members.length
            ? members.slice(0, 3).map(game => game.title).join(', ') : 'New matches will appear automatically'}</small>
        </span>
        <span className="row">Review<ChevronRight size={15}/></span>
      </button>
    </> : <>
      {rules && <button className="row link list-back" onClick={() => setReview(false)}><ArrowLeft size={16}/>Edit rules</button>}
      <GameChoices draft={{...draft, rules}} members={members} library={library} change={setDraft}
        showMembers={!panel.chooseGames && members.length > 0}/>
    </>}
    {exceptions > 0 && <div className="row list-exceptions">
      <span>{draft.ids.length} added manually, {draft.excluded.length} excluded</span>
      <button className="link push" onClick={() => setDraft({...draft, ids: [], excluded: []})}>Reset exceptions</button>
    </div>}
    <div className="row list-footer">
      {original && <button className="icon-btn" aria-label="Delete list" title="Delete list" disabled={busy}
        onClick={() => setDeleting(true)}><Trash2 size={16}/></button>}
      <span className="muted">{rules ? 'Updates automatically' : members.length + ' selected'}</span>
      <button className="btn primary push" disabled={!ready || busy} onClick={submit}>
        {original ? 'Save changes' : 'Create list'}
      </button>
    </div>
  </>
}

function RuleSearch({label, placeholder, value, options, change, series}: {
  label: string, placeholder: string, value?: string, options: string[], change: (value: string) => void, series?: boolean
}) {
  const dialog = useContext(DialogContainer)
  return <div className="field">
    <label htmlFor={series ? 'list-series' : 'list-tag'}>{label}</label>
    <Autocomplete.Root items={options} value={value ?? ''} onValueChange={change} limit={40}
      filter={series ? (item, query) => matchesTitle(item, query) || initials(item) === query.toLowerCase() : undefined}>
      <Autocomplete.Input id={series ? 'list-series' : 'list-tag'} placeholder={placeholder} maxLength={series ? 256 : 100}/>
      <Autocomplete.Portal container={dialog}>
        <Autocomplete.Positioner className="dropdown-position" positionMethod="fixed" sideOffset={5}>
          <Autocomplete.Popup className="dropdown-menu">
            <Autocomplete.List className="dropdown-list">
              {(item: string) => <Autocomplete.Item className="dropdown-option" key={item} value={item}>{item}</Autocomplete.Item>}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  </div>
}

function RuleFields({rules, tags, games, change}: {
  rules: ListRules, tags: string[], games: Game[], change: (changes: Partial<ListRules>) => void
}) {
  const series = useMemo(() => seriesOptions(games), [games])
  return <>
    <div className="row list-match">
      <span>Match</span>
      <Dropdown label="Match rules" options={[{value: 'all', label: 'All rules'}, {value: 'any', label: 'Any rule'}]}
        value={rules.any ? 'any' : 'all'} onChange={value => change({any: value === 'any' || undefined})}/>
      <label className="row push">
        <input type="checkbox" checked={!!rules.favorites} onChange={event => change({favorites: event.target.checked || undefined})}/>
        {rules.any ? 'Favorites' : 'Favorites only'}
      </label>
    </div>
    <div className="pair list-rules">
      <RuleSearch series label="Title contains" placeholder="Series or title" options={series}
        value={rules.title} change={title => change({title})}/>
      <RuleSearch label="Genre or tag" placeholder="Any tag" options={tags} value={rules.tag} change={tag => change({tag})}/>
      <div className="field">Platform
        <PlatformSelect label="Platform" choices={[...platforms]} value={rules.platform ?? ''}
          onChange={value => change({platform: value as Platform || undefined})}/>
      </div>
      <div className="field">Status
        <Dropdown label="Status" value={rules.status ?? ''} onChange={value => change({status: value as Status || undefined})}
          options={[{value: '', label: 'All statuses'}, ...statuses.map(value => ({value, label: value}))]}/>
      </div>
      <label className="field">Max hours left
        <input type="number" min="0.1" step="0.1" max="100000" inputMode="decimal" placeholder="Any duration"
          value={rules.hoursLeft ?? ''} onChange={event => change({hoursLeft: event.target.value ? Number(event.target.value) : undefined})}/>
      </label>
      <label className="field">Min achievements (%)
        <input type="number" min="1" max="100" inputMode="numeric" placeholder="Any progress"
          value={rules.achievements ?? ''} onChange={event => change({achievements: event.target.value ? Number(event.target.value) : undefined})}/>
      </label>
    </div>
  </>
}

function GameChoices({draft, library, members, showMembers, change}: {
  draft: GameList, library: ListLibrary, members: Game[], showMembers: boolean, change: (list: GameList) => void
}) {
  const [selected, setSelected] = useState(showMembers)
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(50)
  const [drag, setDrag] = useState<string>()
  const ids = new Set(members.map(game => game.id))
  const games = (selected ? members : library.games).filter(game => matchesTitle(game.title, query))
  const ordered = selected && !draft.rules && !query.trim()

  function move(id: string, target: string) {
    if (id === target) return
    const next = [...draft.ids]
    const index = next.indexOf(target)
    next.splice(next.indexOf(id), 1)
    next.splice(index, 0, id)
    change({...draft, ids: next})
  }

  return <>
    <div className="row list-search">
      <label className="search">
        <Search size={16}/><input type="search" aria-label="Search library" placeholder={selected ? 'Search this list' : 'Search library'}
          value={query} onChange={event => {setQuery(event.target.value); setShown(50)}}/>
        {query && <button aria-label="Clear search" onClick={() => setQuery('')}><X size={15}/></button>}
      </label>
      <button className="btn" aria-pressed={selected} onClick={() => {setSelected(!selected); setQuery(''); setShown(50)}}>
        {selected ? 'All games' : 'In list (' + members.length + ')'}
      </button>
    </div>
    {query.trim() && !selected && games.some(game => !ids.has(game.id)) &&
      <button className="link list-back" onClick={() => change(setMembership(draft, games, true, library))}>
        Add all {games.length} matches
      </button>}
    <div className="list-results list-games" key={String(selected) + query}>
      {!games.length && <p className="muted">{query ? 'No matching games' : selected ? 'This list is empty.' : 'Your library is empty.'}</p>}
      {games.slice(0, shown).map((game, index) => <div className="list-entry" key={game.id} draggable={ordered}
        onDragStart={event => {setDrag(game.id); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', game.id)}}
        onDragEnd={() => setDrag(undefined)}
        onDragOver={event => {if (drag) event.preventDefault()}}
        onDrop={event => {event.preventDefault(); if (drag) move(drag, game.id); setDrag(undefined)}}>
        {ordered && <GripVertical size={15}/>}
        <button className="list-row" aria-pressed={ids.has(game.id)}
          onClick={() => change(setMembership(draft, [game], !ids.has(game.id), library))}>
          <span className="mini"><Cover game={game}/></span>
          <span className="list-label">{game.title}<small><PlatformIcon platform={game.platform}/>{game.platform}</small></span>
          <span className="list-check">{ids.has(game.id) && <Check size={14}/>}</span>
        </button>
        {ordered && <>
          <button className="icon-btn" aria-label={'Move ' + game.title + ' up'} disabled={!index}
            onClick={() => move(game.id, games[index - 1].id)}><ArrowUp size={16}/></button>
          <button className="icon-btn" aria-label={'Move ' + game.title + ' down'} disabled={index === games.length - 1}
            onClick={() => move(game.id, games[index + 1].id)}><ArrowDown size={16}/></button>
        </>}
      </div>)}
      {games.length > shown && <button className="btn wide" onClick={() => setShown(shown + 50)}>Show more games</button>}
    </div>
  </>
}
