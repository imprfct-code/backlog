import { guestBoard, guestKey } from './guestTiers'
import { Skeleton } from './Skeleton'
import * as motion from 'motion/react-m'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent as KeyEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTierDrag } from './useTierDrag'
import { ArrowLeft, ArrowRight, Check, ChevronDown, Eye, EyeOff, Globe, Lock, Pencil, Plus, RotateCcw, Search, Swords, Trash2, Undo2, X } from 'lucide-react'
import { statuses, withoutGames, type Game, type Source, type TierRow } from '../shared'
import { customGameLimit, tierKey, tierLibrary, type TierBoard, type TierGame } from '../tiers'
import { GameInfo, GameLink, StoreCover } from './GameInfo'
import { searchStore, StorePicker } from './StoreSearch'
import type { Wish } from '../wishlist'
import { api } from './api'
import { matchesTitle } from './games'
import { ActionMenu } from './ActionMenu'
import { Dropdown } from './Dropdown'
import { PixelIcon } from './PixelIcon'
import { TierDuels } from './TierDuels'
import { Cover, Modal, MoreButton } from './ui'
import './tier.css'

type Props = {
  games: Game[]
  guest: boolean
  adding: boolean
  setAdding: (adding: boolean) => void
  signIn: () => void
  onVisibility: (shareId: string | null) => void
  onBoardChange: (board: TierBoard) => void
}
type SavedBoard = TierBoard & { shareId: string | null }
type PublicBoard = {
  author: string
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

function TierCover({game, onFound}: ComponentProps<typeof StoreCover>) {
  const words = game.title.match(/[\p{L}\p{N}]+/gu) ?? []
  const mark = words.length > 1 ? words[0]!.charAt(0) + words.at(-1)!.charAt(0) : words[0]?.slice(0, 2)
  return <span className="tier-cover" data-mark={mark?.toUpperCase() || '?'} title={game.title}>
    <StoreCover game={game} onFound={onFound}/>
  </span>
}

function navigateTiles(event: KeyEvent<HTMLDivElement>) {
  const tile = event.target
  if (!(tile instanceof HTMLButtonElement) || !tile.matches('.tier-game')) return
  if (!event.key.startsWith('Arrow') || event.altKey || event.ctrlKey || event.metaKey) return
  const tiles = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button.tier-game')]
  const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1
  const index = tiles.indexOf(tile)
  let next: HTMLButtonElement | undefined = tiles[index + step]
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    const origin = tile.getBoundingClientRect()
    let row: number | undefined
    let distance = Infinity
    next = undefined
    for (let i = index + step; tiles[i]; i += step) {
      const {top, left} = tiles[i].getBoundingClientRect()
      if (top === origin.top) continue
      if (row !== undefined && row !== top) break
      row = top
      if (Math.abs(left - origin.left) >= distance) break
      distance = Math.abs(left - origin.left)
      next = tiles[i]
    }
  }
  if (next) {
    event.preventDefault()
    next.focus()
  }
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

export function TierList({ games, guest, adding, setAdding, signIn, onVisibility, onBoardChange }: Props) {
  const [saved, setSaved] = useState<TierBoard>()
  const view = useMemo(() => saved && tierLibrary(games, saved), [games, saved])
  const [saving, setSaving] = useState(false)
  const [shareId, setShareId] = useState<string | null>(null)
  const [visibilityOpen, setVisibilityOpen] = useState(false)
  const [comparing, setComparing] = useState(false)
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
      const board = {rows: rows.length ? rows : defaultRows, custom, hidden}
      setSaved(board)
      onBoardChange(board)
      setShareId(shareId)
      onVisibility(shareId)
    }).catch(() => {
      if (active) setError('Could not load your rankings.')
    })
    return () => { active = false }
  }, [guest, retry, onVisibility, onBoardChange])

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
        onBoardChange(next)
      } catch {
        setError('Could not save rankings on this device.')
      }
      return
    }
    setSaving(true)
    const write = pendingSave.then(async () => {
      try {
        await api('/api/tiers', 'PUT', next)
        onBoardChange(next)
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
    if (inRow && dragged === game && drop) return <span key="target" className="tier-game tier-target" aria-hidden="true"/>
    return (
      <motion.button key={game.id} layout layoutId={dragged === game ? undefined : 'tier-' + game.id} className="tier-game"
        aria-label={(game.hidden ? 'Restore ' : 'Rank ') + title} aria-haspopup="dialog"
        data-game={game.id} data-source={dragged === game} data-hidden={game.hidden}
        draggable={false} onDragStart={event => event.preventDefault()}
        onPointerDown={event => { if (!game.hidden) begin(event, game.id, move) }}
        onClick={() => setSelectedId(game.id)}>
        <TierCover game={game} onFound={cover => {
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
        {dragged && <motion.div className="tier-game" layoutId={'tier-' + dragged.id} transition={{type: false}}>
          <TierCover game={dragged}/>
        </motion.div>}
      </div>, document.body)}
      <div className="tier-top row">
        <div className="tier-summary muted" role="status">
          <span><strong>{ranked.size}</strong> of {total} ranked</span>
          <span className="tier-meter" aria-hidden="true">
            <span style={{width: (total ? ranked.size / total : 0) * 100 + '%'}}/>
          </span>
          <span className="tier-access">
            {shareId ? <><Globe size={14}/>Public</> : <><Lock size={14}/>{guest ? 'On this device' : 'Private'}</>}
            {saving && <span>Saving…</span>}
          </span>
        </div>
        <button className="btn primary" onClick={() => setComparing(true)} disabled={ranked.size < 2}
          title={ranked.size < 2 ? 'Rank two games to compare them' : 'Compare ranked games'}
          aria-label="Compare ranked games" aria-haspopup="dialog">
          <Swords size={16}/>Compare
        </button>
        <ActionMenu label="Tier list actions" items={[
          {label: 'Undo last edit', icon: <Undo2 size={16}/>, onClick: undo, disabled: !previous},
          {label: guest ? 'Sharing settings' : shareId ? 'Unpublish tier list' : 'Publish tier list',
            icon: shareId ? <Globe size={16}/> : <Lock size={16}/>, onClick: () => setVisibilityOpen(true)},
          {label: 'Reset tiers', icon: <RotateCcw size={16}/>, disabled: isDefault, danger: true,
            onClick: () => {
              if (window.confirm('Restore the default tiers and unrank all games?')) edit(defaultRows)
            }},
        ]}/>
      </div>
      {error ? <p className="tier-notice error" role="alert">
        {error} <button className="link" onClick={() => save(saved)}>Retry</button>
      </p> : shareId && <p className="tier-notice muted">
        {local ? 'This link only works on this device.' : 'Share the address in your browser.'}
      </p>}
      <div className="tier-layout">
        <div>
          <div className="tier-board game-panel" onKeyDown={navigateTiles}>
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
            <button className="tier-action" onClick={() => setEditing(rows.length)}><PixelIcon name="plus" size={14}/>Add tier</button>
          )}
        </div>
        <div className="tier-pool game-panel" data-expanded={expanded} data-tier={showHidden ? undefined : -1} data-over={drop?.tier === -1}>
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
            <button className="tier-action" aria-haspopup="dialog" onClick={() => setAdding(true)}><PixelIcon name="plus" size={14}/>Add game</button>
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
            <div className="tier-games" onKeyDown={navigateTiles}>{pool.slice(0, limit).map(game => tile(game))}</div>
            {pool.length > limit && <MoreButton onClick={() => setLimit(limit + 72)}/>}
            {!pool.length && <p className="muted">
              {showHidden && !hiddenCount ? 'No hidden games.' : filter || query ? 'No matching games.' :
                total ? 'All games ranked.' : 'No games yet.'}
            </p>}
          </motion.div>
        </div>
      </div>

      {comparing && <TierDuels rows={visibleRows} library={library} close={() => setComparing(false)}
        apply={order => {
          let index = 0
          edit(rows.map(row => ({...row, ids: row.ids.map(id => ranked.has(id) ? order[index++] : id)})))
          setComparing(false)
        }}/>}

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
          <p className="muted">Custom games stay out of your library.</p>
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
      {board === undefined ? <Skeleton view="Tier list"/> : !board ? (
        <div className="stack">
          <h1>Tier list unavailable</h1>
          <p className="muted">Check the address or ask the owner if this list is still public.</p>
          <a className="link" href="/">Go to Backlog</a>
        </div>
      ) : !board.rows.some(row => row.games.length) ? <p className="muted">No games ranked yet.</p> : (
        <section className="tiers" aria-label={'Tier list by ' + board.author}>
          <div className="tier-board game-panel" onKeyDown={navigateTiles}>
            {board.rows.map((row, index) => (
              <div className="tier-rank" key={index} hidden={!row.games.length}>
                <h2 className="tier-label" data-long={row.label.length > 2}>{row.label}</h2>
                <div className="tier-slots">
                  {row.games.map(game => (
                    <GameLink key={game.title} className="tier-game" game={game}><TierCover game={game}/></GameLink>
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
