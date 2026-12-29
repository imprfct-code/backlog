import { guestBoard, guestKey } from './guestTiers'
import { Skeleton } from './Skeleton'
import * as motion from 'motion/react-m'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTierDrag } from './useTierDrag'
import { ArrowLeft, ArrowRight, Check, ChevronDown, Eye, EyeOff, Globe, Lock, Pencil, Plus, RotateCcw, Search, Trash2, Undo2, X } from 'lucide-react'
import { statuses, withoutGames, type Game, type Source, type TierRow } from '../shared'
import { customGameLimit, tierKey, tierLibrary, type TierBoard, type TierGame } from '../tiers'
import { GameInfo, GameLink, StoreCover } from './GameInfo'
import { searchStore, StorePicker } from './StoreSearch'
import type { Wish } from '../wishlist'
import { api } from './api'
import { matchesTitle } from './games'
import { Dropdown } from './Dropdown'
import { Cover, Modal } from './ui'
import './tier.css'

type Props = {
  games: Game[]
  guest: boolean
  adding: boolean
  setAdding: (adding: boolean) => void
  signIn: () => void
  onVisibility: (shareId: string | null) => void
}
type SavedBoard = TierBoard & { shareId: string | null }
type PublicBoard = {
  author: string
  username: string
  rows: { label: string; games: Pick<TierGame, 'title' | 'cover' | 'platform'>[] }[]
}

const filters = [
  { value: '', label: 'All games' },
  { value: 'custom', label: 'Custom' },
  ...['Favorites', ...statuses].map(value => ({ value, label: value })),
]
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
const defaultRows: TierRow[] = ['S', 'A', 'B', 'C', 'D', 'F'].map(label => ({ label, ids: [] }))
let pendingSave = Promise.resolve()

function gameLabel(game: Pick<TierGame, 'title' | 'platform'>) {
  return game.platform ? game.title + ' (' + game.platform + ')' : game.title
}

function placeGame(rows: TierRow[], id: string, tier: number, before?: string) {
  return rows.map((row, index) => {
    if (tier !== index && !row.ids.includes(id)) return row
    const ids = row.ids.filter(value => value !== id)
    if (tier === index) ids.splice(before ? ids.indexOf(before) : ids.length, 0, id)
    return {...row, ids}
  })
}

async function loadBoard(guest: boolean): Promise<SavedBoard> {
  if (guest) return { ...guestBoard(), shareId: null }
  await pendingSave
  return api<SavedBoard>('/api/tiers')
}

export function TierList({ games, guest, adding, setAdding, signIn, onVisibility }: Props) {
  const [saved, setSaved] = useState<TierBoard>()
  const view = useMemo(() => saved && tierLibrary(games, saved), [games, saved])
  const [saving, setSaving] = useState(false)
  const [shareId, setShareId] = useState<string | null>(null)
  const [visibilityOpen, setVisibilityOpen] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [editing, setEditing] = useState<number>()
  const [previous, setPrevious] = useState<TierBoard>()
  const [selectedId, setSelectedId] = useState<string>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [limit, setLimit] = useState(72)
  const [expanded, setExpanded] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const {drag, ghost, begin, suppressClick} = useTierDrag()
  const tray = useRef<HTMLDivElement>(null)
  const foundCovers = useRef(new Map<string, string>())

  useEffect(() => {
    let active = true
    setSaved(undefined)
    setPrevious(undefined)
    setError('')
    loadBoard(guest).then(({ rows, custom = [], hidden = [], shareId }) => {
      if (!active) return
      setSaved({rows: rows.length ? rows : defaultRows, custom, hidden})
      setShareId(shareId)
      onVisibility(shareId)
    }).catch(() => {
      if (active) setError('Could not load your rankings.')
    })
    return () => { active = false }
  }, [guest, retry, onVisibility])

  function save(board: TierBoard) {
    const custom = board.custom.map(game => {
      const cover = foundCovers.current.get(game.id)
      return cover && !game.cover ? {...game, cover} : game
    })
    const next = {...board, custom}
    setSaved(next)
    setError('')
    if (guest) {
      try {
        localStorage.setItem(guestKey, JSON.stringify(next))
      } catch {
        setError('Could not save rankings on this device.')
      }
      return
    }
    setSaving(true)
    const write = pendingSave.then(async () => {
      try {
        await api('/api/tiers', 'PUT', next)
      } catch {
        if (pendingSave === write) setError('Rankings not saved.')
      } finally {
        if (pendingSave === write) setSaving(false)
      }
    })
    pendingSave = write
  }

  function undo() {
    if (!previous) return
    setPrevious(undefined)
    save(previous)
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!previous || event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey) return
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return
    if (document.querySelector('dialog[open], [role="combobox"][aria-expanded=true]')) return
    if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches('input, textarea'))) return
    event.preventDefault()
    undo()
  })

  useEffect(() => {
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  if (!saved || !view) return error ? (
    <div className="row"><span className="error">{error}</span>
      <button className="link" onClick={() => setRetry(retry + 1)}>Try again</button>
    </div>
  ) : <Skeleton view="Tier list"/>

  const { library, groups, rows, hiddenCount } = view
  const { custom, hidden } = saved
  const total = library.size - hiddenCount
  const showHidden = filter === 'hidden'
  const selected = selectedId && library.get(selectedId)
  const visibleRows = rows.map(row => ({ ...row, ids: row.ids.filter(id => library.has(id)) }))
  const ranked = new Set(visibleRows.flatMap(row => row.ids))
  const isDefault = !ranked.size && rows.length === defaultRows.length &&
    rows.every((row, index) => row.label === defaultRows[index].label)
  const pool = [...library.values()].filter(game => {
    if (game.hidden !== showHidden || ranked.has(game.id)) return false
    if (!matchesTitle(game.title, query) && !game.copies.some(copy => matchesTitle(copy.title, query))) return false
    if (showHidden) return true
    if (filter === 'custom') return !!game.custom
    return !filter || game.copies.some(copy => filter === 'Favorites' ? copy.favorite : copy.status === filter)
  })

  function filterPool(text: string, status: string) {
    setQuery(text)
    setFilter(status)
    setLimit(72)
    tray.current?.scrollTo(0, 0)
  }

  function edit(next: TierRow[], entries = custom, excluded = hidden) {
    setPrevious(saved)
    save({rows: next, custom: entries, hidden: excluded})
  }

  function addGame(title: string, cover: string) {
    const existing = groups.get(tierKey(title))
    if (existing) setSelectedId(existing.id)
    else {
      const game = {id: 'custom-' + crypto.randomUUID(), title, cover}
      edit(rows, [game, ...custom])
      filterPool('', '')
      setSelectedId(game.id)
    }
    setAdding(false)
  }

  function rename(label: string) {
    if (editing === undefined) return
    const next = [...rows]
    next[editing] = { label, ids: rows[editing]?.ids ?? [] }
    edit(next)
    setEditing(undefined)
  }

  function move(id: string, tier: number, before?: string) {
    if (id === before || (tier === -1 && !ranked.has(id))) return
    const current = visibleRows[tier]?.ids.indexOf(id) ?? -1
    if (current >= 0 && visibleRows[tier].ids[current + 1] === before) return
    edit(placeGame(rows, id, tier, before))
  }

  const dragged = drag && library.get(drag.id)
  const drop = drag?.target
  const preview = dragged && drop ? placeGame(visibleRows, dragged.id, drop.tier, drop.before) : visibleRows

  function tile(game: TierGame, inRow = false) {
    const title = gameLabel(game)
    if (inRow && dragged === game && drop) {
      return <span key="target" className="tier-game tier-target" aria-hidden="true"><StoreCover game={game}/></span>
    }
    return (
      <motion.button key={game.id} layout="position" layoutId={'tier-' + game.id} className="tier-game" title={title}
        aria-label={(game.hidden ? 'Restore ' : 'Rank ') + title} aria-haspopup="dialog"
        data-game={game.id} data-source={dragged === game} data-hidden={game.hidden}
        draggable={false} onDragStart={event => event.preventDefault()}
        onPointerDown={event => { if (!game.hidden) begin(event, game.id, move) }}
        onClick={() => setSelectedId(game.id)}>
        <StoreCover game={game} onFound={cover => {
          if (game.custom) foundCovers.current.set(game.custom.id, cover)
        }}/>
      </motion.button>
    )
  }

  return (
    <section className="tiers" data-dragging={!!drag}
      onPointerDownCapture={() => { suppressClick.current = false }}
      onClickCapture={event => {
        if (!suppressClick.current || !event.detail) return
        event.stopPropagation()
        event.preventDefault()
      }}>
      {createPortal(<div ref={ghost} className="tier-ghost" aria-hidden="true">
        {dragged && <>
          <div className="tier-game"><StoreCover key={dragged.id} game={dragged}/></div>
          {drop && <span>{drop.tier < 0 ? 'Unranked' : preview[drop.tier].label + ' · ' + (preview[drop.tier].ids.indexOf(dragged.id) + 1)}</span>}
        </>}
      </div>, document.body)}
      <div className="tier-top row">
        <span className="muted">{guest ? 'Guest rankings stay on this device.' : shareId
          ? local ? 'This link only works on this device.' : 'Share the address in your browser.'
          : 'Only you can see this list. Publish to let friends view it.'}</span>
        <span role="status" className="muted">
          {error ? <span className="error">{error} <button className="link" onClick={() => save(saved)}>Retry</button></span>
            : saving ? 'Saving…' : ranked.size + ' of ' + total + ' ranked'}
        </span>
        <button className="tier-action" disabled={!previous} onClick={undo} aria-keyshortcuts="Control+Z Meta+Z"
          title="Undo last edit" aria-label="Undo"><Undo2 size={15}/><span>Undo</span></button>
        <button className="tier-action" disabled={isDefault} onClick={() => edit(defaultRows)}
          title="Restore default tiers and unrank all games" aria-label="Reset"><RotateCcw size={14}/><span>Reset</span></button>
        <button className="btn" aria-haspopup="dialog" onClick={() => setVisibilityOpen(true)}>
          {shareId ? <><Globe size={15}/>Public</> : <><Lock size={15}/>{guest ? 'Private' : 'Publish'}</>}
        </button>
      </div>
      <div className="tier-layout">
        <div>
          <div className="tier-board">
            {preview.map((row, index) => (
              <div key={index} className="tier-rank" data-tier={index} data-over={drop?.tier === index}>
                <div className="tier-name">
                  <button className="tier-label" title="Edit tier" aria-label={'Edit tier ' + row.label}
                    data-long={row.label.length > 2} disabled={editing === index} onClick={() => setEditing(index)}>
                    {row.label}<Pencil size={11}/>
                  </button>
                  {editing === index && <TierEditor row={row} save={rename} cancel={() => setEditing(undefined)}
                    remove={rows.length > 1 ? () => {
                      edit(rows.filter((_, i) => i !== index))
                      setEditing(undefined)
                    } : undefined}/>}
                </div>
                <div className="tier-slots" role="group" aria-label={row.label + ' tier'}>
                  {row.ids.map(id => tile(library.get(id)!, true))}
                </div>
              </div>
            ))}
          </div>
          {rows.length < 12 && (editing === rows.length ?
            <TierEditor save={rename} cancel={() => setEditing(undefined)}/> :
            <button className="tier-action" onClick={() => setEditing(rows.length)}><Plus size={15}/>Add tier</button>
          )}
        </div>
        <div className="tier-pool" data-expanded={expanded} data-tier={showHidden ? undefined : -1} data-over={drop?.tier === -1}>
          <div className="row">
            <div className="tier-pool-title">
              <h3>{showHidden ? 'Hidden' : 'Unranked'}</h3><span className="muted">{pool.length}</span>
              {(pool.length > 4 || expanded) && <button aria-label={expanded ? 'Collapse games' : 'Expand games'}
                aria-expanded={expanded} aria-controls="tier-tray" onClick={() => {
                  setExpanded(!expanded)
                  tray.current?.scrollTo(0, 0)
                }}><ChevronDown size={16}/></button>}
            </div>
            <button className="icon-btn tier-find" aria-label="Search and filter games" aria-expanded={searchOpen}
              aria-controls="tier-tools" onClick={() => setSearchOpen(!searchOpen)}>
              {searchOpen ? <X size={17}/> : <Search size={17}/>}
            </button>
            {(query || filter) && <button className="tier-action" aria-label="Clear filters" onClick={() => filterPool('', '')}>
              Clear<span> filters</span>
            </button>}
            <button className="tier-action" aria-haspopup="dialog" onClick={() => setAdding(true)}><Plus size={15}/>Add game</button>
          </div>
          <div id="tier-tools" className="tier-tools" data-open={searchOpen}>
            <div className="search">
              <Search size={15}/>
              <input type="search" enterKeyHint="search" aria-label={showHidden ? 'Search hidden games' : 'Search unranked games'} placeholder="Search" value={query}
                onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }}
                onChange={event => filterPool(event.target.value, filter)} />
              {query && <button aria-label="Clear search" onClick={() => filterPool('', filter)}><X size={14}/></button>}
            </div>
            <Dropdown label="Filter unranked games" value={filter} options={[...filters, {value: 'hidden', label: 'Hidden', hint: String(hiddenCount)}]}
              onChange={value => filterPool(query, value)}/>
          </div>
          <motion.div layoutScroll id="tier-tray" className="tier-scroll" ref={tray} role="region" aria-label={showHidden ? 'Hidden games' : 'Unranked games'} tabIndex={0}>
            <div className="tier-games">{pool.slice(0, limit).map(game => tile(game))}</div>
            {pool.length > limit && <button className="btn wide" onClick={() => setLimit(limit + 72)}>Show more</button>}
            {!pool.length && <p className="muted">
              {showHidden && !hiddenCount ? 'No hidden games.' : filter || query ? 'No matching games.' :
                total ? 'All games ranked.' : 'Add a game to start ranking.'}
            </p>}
          </motion.div>
          {!showHidden && pool.length > 0 && <p className="tier-hint muted">
            {expanded ? 'Hold a cover to drag it' : 'Drag a cover into a tier'} or tap to choose.
          </p>}
        </div>
      </div>

      {visibilityOpen && <VisibilityDialog published={!!shareId} close={() => setVisibilityOpen(false)}
        signIn={guest ? signIn : undefined} ranked={ranked.size} saving={saving} failed={!!error}
        onVisibility={id => {
          setShareId(id)
          setVisibilityOpen(false)
          onVisibility(id)
        }}/>}

      {adding && <AddTierGame initial={query} groups={groups} atLimit={custom.length >= customGameLimit}
        add={addGame} close={() => setAdding(false)}/>}
      {!adding && selected && <ChooseRank game={selected} rows={visibleRows} move={move} close={() => setSelectedId(undefined)}
        toggleHidden={() => {
          const excluded = selected.hidden ? hidden.filter(key => key !== selected.key) : [...hidden, selected.key]
          edit(withoutGames(rows, new Set([selected.id])), custom, excluded)
          setSelectedId(undefined)
        }}
        remove={id => {
          const copy = selected.copies[0]
          const next = copy ? rows.map(row => ({ ...row, ids: row.ids.map(value => value === id ? copy.id : value) }))
            : withoutGames(rows, new Set([id]))
          edit(next, custom.filter(game => game.id !== id), copy ? hidden : hidden.filter(key => key !== selected.key))
          setSelectedId(undefined)
        }}/>}
    </section>
  )
}

type AddProps = {
  initial: string
  groups: Map<string, TierGame>
  atLimit: boolean
  add: (title: string, cover: string) => void
  close: () => void
}

function AddTierGame({initial, groups, atLimit, add, close}: AddProps) {
  const [text, setText] = useState(initial.slice(0, 256))
  const [store, setStore] = useState<Source>('Steam')
  const [results, setResults] = useState<Wish[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const title = text.trim()
  const existing = groups.get(tierKey(title))
  const full = atLimit && !existing

  async function search(source: Source) {
    setStore(source)
    setResults([])
    setMessage('')
    if (!title || title.length > 100 || busy) return
    setBusy(true)
    try {
      const games = await searchStore(title, source)
      setResults(games)
      if (!games.length) setMessage('No covers found. You can still add the title.')
    } catch (error) {
      setMessage((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <Modal close={close}>
    <form className="stack tier-custom" onSubmit={event => {
      event.preventDefault()
      if (title && !full && !busy) {
        const match = results.find(game => tierKey(game.title) === tierKey(title))
        add(title, match?.cover ?? '')
      }
    }}>
      <h2 id="dialog-title">Add to tier list</h2>
      <label className="field">Game title
        <input autoFocus={matchMedia('(pointer: fine)').matches} required maxLength={256} placeholder="Mirror’s Edge" value={text} readOnly={busy}
          onChange={event => { setText(event.target.value); setResults([]); setMessage('') }}/>
      </label>
      {existing ? <p className="muted">{existing.hidden ? 'This game is hidden from your tier list.' : 'This game is already on your list.'}</p> :
        full ? <p className="error">You can add up to {customGameLimit} custom games.</p> : <>
          <div className="row">
            <StorePicker value={store} onChange={search} disabled={busy}/>
            <button type="button" className="btn push" onClick={() => search(store)}
              disabled={busy || !title || title.length > 100}><Search size={15}/>Find cover</button>
          </div>
          {busy && <Skeleton view="rows"/>}
          {message && <p className="muted" role="status">{message}</p>}
          {!!results.length && <div className="tier-results">
            {results.map((game, index) => (
              <button className="row" type="button" key={index} onClick={() => add(game.title, game.cover)}>
                <span className="mini"><Cover game={game}/></span>
                <span>{game.title}</span><Plus size={16} className="push"/>
              </button>
            ))}
          </div>}
          <p className="muted">Pick a cover or add by title to find one automatically. Custom games stay out of your library.</p>
        </>}
      <button className="btn primary" disabled={!title || full || busy}>{existing ? 'Open game' : 'Add by title'}</button>
    </form>
  </Modal>
}

type EditorProps = {
  row?: TierRow
  save: (label: string) => void
  cancel: () => void
  remove?: () => void
}

function TierEditor({ row, save, cancel, remove }: EditorProps) {
  const [value, setValue] = useState(row?.label ?? '')
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [])

  function finish() {
    const label = value.trim()
    if (!label || label === row?.label) cancel()
    else save(label)
  }

  return (
    <form className={row ? 'tier-editor tier-label' : 'tier-editor tier-add'} data-long={row && value.length > 2}
      onSubmit={event => {event.preventDefault(); finish()}}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) finish() }}
      onKeyDown={event => { if (event.key === 'Escape') cancel() }}>
      {!row && <Plus size={15}/>}
      <textarea ref={input} rows={1} maxLength={32} aria-label="Tier name" placeholder="Tier name"
        value={value} onChange={event => setValue(event.target.value.replace(/\n/g, ' '))}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            finish()
          }
        }}/>
      <div className="tier-editor-actions" onPointerDown={event => event.preventDefault()}>
        <button className="icon-btn" title="Save tier" aria-label="Save tier" disabled={!value.trim()}><Check size={16}/></button>
        {remove && <button type="button" className="icon-btn" title="Remove tier and unrank its games" aria-label="Remove tier"
          onClick={remove}><Trash2 size={15}/></button>}
        <button type="button" className="icon-btn" title="Cancel" aria-label="Cancel" onClick={cancel}><X size={16}/></button>
      </div>
    </form>
  )
}

type RankProps = {
  game: TierGame
  toggleHidden: () => void
  remove: (id: string) => void
  rows: TierRow[]
  move: (id: string, tier: number, before?: string) => void
  close: () => void
}

function ChooseRank({ game, rows, move, close, remove, toggleHidden }: RankProps) {
  const custom = game.custom
  const rank = rows.findIndex(row => row.ids.includes(game.id))
  const position = rows[rank]?.ids.indexOf(game.id)

  return (
    <Modal close={close}>
      <GameInfo game={game}>
        <p className="muted row">
          <span>{game.hidden ? 'Hidden' : rank < 0 ? 'Unranked' : rows[rank].label}</span>
          {rank >= 0 && <span>{position + 1} of {rows[rank].ids.length}</span>}
        </p>
        {!game.hidden && <div className="tier-choices" role="group" aria-label="Choose a tier"
          data-compact={rows.length <= 6 && rows.every(row => row.label.length <= 2)}>
          {rows.map((row, index) => (
            <button className="tier-label" key={index} aria-pressed={rank === index} data-long={row.label.length > 8}
              onClick={() => {
                if (rank !== index) move(game.id, index)
                close()
              }}>{row.label}</button>
          ))}
        </div>}
        {rank >= 0 && <>
          <div className="tier-move">
            <button className="btn" disabled={position === 0} onClick={() => move(game.id, rank, rows[rank].ids[position - 1])}>
              <ArrowLeft size={15}/>Move left
            </button>
            <button className="btn" disabled={position === rows[rank].ids.length - 1}
              onClick={() => move(game.id, rank, rows[rank].ids[position + 2])}>Move right<ArrowRight size={15}/></button>
          </div>
          <button className="link" onClick={() => {move(game.id, -1); close()}}>Move to unranked</button>
        </>}
        {game.hidden ? <button className="btn primary" onClick={toggleHidden}><Eye size={16}/>Restore to unranked</button> :
          <button className="tier-action" onClick={toggleHidden}><EyeOff size={16}/>Hide from tier list</button>}
        {custom && <button className="tier-action" onClick={() => remove(custom.id)}>
          <Trash2 size={15}/>{game.copies.length ? 'Remove custom copy' : 'Remove from tier list'}
        </button>}
      </GameInfo>
    </Modal>
  )
}

type VisibilityProps = {
  published: boolean
  onVisibility: Props['onVisibility']
  close: () => void
  signIn?: () => void
  ranked: number
  saving: boolean
  failed: boolean
}

function VisibilityDialog({ published, onVisibility, close, signIn, ranked, saving, failed }: VisibilityProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const action = published ? 'Unpublish tier list' : 'Publish tier list'

  async function confirm() {
    setError('')
    setBusy(true)
    try {
      await pendingSave
      if (published) {
        await api('/api/tiers/share', 'DELETE')
        onVisibility(null)
      } else {
        const { shareId } = await api<{ shareId: string }>('/api/tiers/share', 'POST')
        onVisibility(shareId)
      }
    } catch {
      setError('Could not change visibility. Please try again.')
      setBusy(false)
    }
  }

  return (
    <Modal close={() => { if (!busy) close() }}>
      <div className="stack">
        <h2 id="dialog-title">{signIn ? 'Tier list visibility' : action + '?'}</h2>
        {signIn ? <>
          <p>Sign in to publish a tier list. Guest rankings stay on this device.</p>
          <button className="btn primary" onClick={() => {close(); signIn()}}>Sign in</button>
        </> : <>
          {published ? (
            <p>Only you will see your rankings. Your public address will be unavailable until you publish again.</p>
          ) : <>
            <p>Anyone with this address will see your display name, tiers, ranked games and platforms. The list updates as you edit it.</p>
            {!ranked && <p className="muted">Rank at least one game before publishing.</p>}
            {failed && <p className="error">Save your rankings before publishing.</p>}
          </>}
          {local && <p className="muted">This address only works on this device while the local server is running.</p>}
          {error && <p role="alert" className="error">{error}</p>}
          <button className={published ? 'btn danger' : 'btn primary'}
            disabled={busy || (!published && (saving || failed || !ranked))} onClick={confirm}>
            {saving && !published ? 'Saving…' : action}
          </button>
          <button className="link" disabled={busy} onClick={close}>Cancel</button>
        </>}
      </div>
    </Modal>
  )
}

export function PublicTierList({ id }: { id: string }) {
  const [board, setBoard] = useState<PublicBoard | null>()

  useEffect(() => {
    let active = true
    setBoard(undefined)
    api<PublicBoard>('/api/public/tiers/' + encodeURIComponent(id))
      .then(data => { if (active) setBoard(data) })
      .catch(() => { if (active) setBoard(null) })
    return () => { active = false }
  }, [id])

  return (
    <main className="tier-public">
      <header>
        <a href="/" className="brand" aria-label="Back to backlog"><img src="/mark.svg" alt=""/>backlog</a>
      </header>
      {board === undefined ? <Skeleton view="Tier list"/> : !board ? (
        <div className="stack">
          <h1>Tier list unavailable</h1>
          <p className="muted">Check the address or ask the owner if this list is still public.</p>
          <a className="link" href="/">Go to backlog</a>
        </div>
      ) : (
        <section className="tiers">
          <h1>Tier list</h1>
          <p className="muted">By <a className="link" href={'/profile/' + board.username}>{board.author}</a></p>
          <div className="tier-board">
            {board.rows.map((row, index) => (
              <div className="tier-rank" key={index}>
                <h2 className="tier-label" data-long={row.label.length > 2}>{row.label}</h2>
                <div className="tier-slots">
                  {row.games.map(game => (
                    <figure key={game.title} aria-label={gameLabel(game)} title={gameLabel(game)}>
                      <GameLink className="tier-game" game={game}><StoreCover game={game}/></GameLink>
                      <figcaption>{game.title}{game.platform && <span>{game.platform}</span>}</figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  )
}
