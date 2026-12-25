import * as motion from 'motion/react-m'
import { useEffect, useEffectEvent, useRef, useState, type DragEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, Globe, Lock, Pencil, Plus, RotateCcw, Search, Trash2, Undo2, X } from 'lucide-react'
import { statuses, withoutGames, type Game, type TierRow } from '../shared'
import { api } from './api'
import { matchesTitle } from './games'
import { Dropdown } from './Dropdown'
import { Cover, Modal } from './ui'
import './tier.css'

type Props = {
  games: Game[]
  guest: boolean
  add: () => void
  signIn: () => void
  onVisibility: (shareId: string | null) => void
}
type SavedBoard = { rows: TierRow[]; shareId: string | null }
type PublicBoard = {
  author: string
  rows: { label: string; games: Pick<Game, 'title' | 'cover' | 'platform'>[] }[]
}
type Drop = { tier: number; before?: string }

const filters = [
  { value: '', label: 'All games' },
  ...['Favorites', ...statuses].map(value => ({ value, label: value })),
]
const guestKey = 'backlog.guest.tiers'
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
const defaultRows: TierRow[] = ['S', 'A', 'B', 'C', 'D', 'F'].map(label => ({ label, ids: [] }))
let pendingSave = Promise.resolve()

function gameLabel(game: Pick<Game, 'title' | 'platform'>) {
  return game.title + ' (' + game.platform + ')'
}

export function clearGuestRankings(ids: Set<string>) {
  const saved = localStorage.getItem(guestKey)
  if (saved) localStorage.setItem(guestKey, JSON.stringify(withoutGames(JSON.parse(saved), ids)))
}

async function loadBoard(guest: boolean): Promise<SavedBoard> {
  if (guest) return { rows: JSON.parse(localStorage.getItem(guestKey) ?? '[]'), shareId: null }
  await pendingSave
  return api<SavedBoard>('/api/tiers')
}

export function TierList({ games, guest, add, signIn, onVisibility }: Props) {
  const [saved, setSaved] = useState<TierRow[]>()
  const [saving, setSaving] = useState(false)
  const [shareId, setShareId] = useState<string | null>(null)
  const [visibilityOpen, setVisibilityOpen] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [editing, setEditing] = useState<number>()
  const [previous, setPrevious] = useState<TierRow[]>()
  const [selected, setSelected] = useState<Game>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [limit, setLimit] = useState(72)
  const [drop, setDrop] = useState<Drop>()
  const dragging = useRef('')
  const tray = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    setSaved(undefined)
    setPrevious(undefined)
    setError('')
    loadBoard(guest).then(({ rows, shareId }) => {
      if (!active) return
      setSaved(rows.length ? rows : defaultRows)
      setShareId(shareId)
      onVisibility(shareId)
    }).catch(() => {
      if (active) setError('Could not load your rankings.')
    })
    return () => { active = false }
  }, [guest, retry, onVisibility])

  function save(next: TierRow[]) {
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
        await api<{ rows: TierRow[] }>('/api/tiers', 'PUT', { rows: next })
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

  if (!saved) return error ? (
    <div className="row"><span className="error">{error}</span>
      <button className="link" onClick={() => setRetry(retry + 1)}>Try again</button>
    </div>
  ) : <p className="muted">Loading rankings…</p>

  const library = new Map(games.map(game => [game.id, game]))
  const rows = saved
  const visibleRows = rows.map(row => ({ ...row, ids: row.ids.filter(id => library.has(id)) }))
  const ranked = new Set(visibleRows.flatMap(row => row.ids))
  const isDefault = !ranked.size && rows.length === defaultRows.length &&
    rows.every((row, index) => row.label === defaultRows[index].label)
  const pool = games.filter(game => !ranked.has(game.id) && matchesTitle(game.title, query) &&
    (filter === 'Favorites' ? game.favorite : !filter || game.status === filter))

  function filterPool(text: string, status: string) {
    setQuery(text)
    setFilter(status)
    setLimit(72)
    tray.current?.scrollTo(0, 0)
  }

  function edit(next: TierRow[]) {
    setPrevious(rows)
    save(next)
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
    edit(rows.map((row, index) => {
      const ids = row.ids.filter(value => value !== id)
      if (tier === index) ids.splice(before ? ids.indexOf(before) : ids.length, 0, id)
      return { ...row, ids }
    }))
  }

  function endDrag() {
    setDrop(undefined)
    dragging.current = ''
  }

  function target(event: DragEvent, tier: number): Drop {
    const item = (event.target as Element).closest<HTMLElement>('[data-game]')
    if (!item || tier < 0) return { tier }
    const box = item.getBoundingClientRect()
    const ids = visibleRows[tier].ids
    const index = ids.indexOf(item.dataset.game!)
    return { tier, before: ids[index + Number(event.clientX > box.left + box.width / 2)] }
  }

  function zone(tier: number) {
    return {
      'data-over': drop?.tier === tier,
      onDragOver(event: DragEvent) {
        if (!dragging.current) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        const next = target(event, tier)
        if (drop?.tier !== tier || drop.before !== next.before) setDrop(next)
      },
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(undefined)
      },
      onDrop(event: DragEvent) {
        event.preventDefault()
        if (dragging.current) move(dragging.current, tier, target(event, tier).before)
        endDrag()
      },
    }
  }

  function tile(game: Game) {
    const title = gameLabel(game)
    return (
      <motion.button key={game.id} layoutId={'tier-' + game.id} className="tier-game" title={title} aria-label={'Rank ' + title}
        data-game={game.id} data-before={drop?.before === game.id} draggable aria-haspopup="dialog"
        onClick={() => setSelected(game)} onDragEndCapture={endDrag}
        onDragStartCapture={event => {
          dragging.current = game.id
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', game.id)
        }}>
        <Cover game={game}/>
      </motion.button>
    )
  }

  return (
    <section className="tiers">
      <div className="tier-top row">
        <span className="muted">{guest ? 'Guest rankings stay on this device.' : shareId
          ? local ? 'This link only works on this device.' : 'Share the address in your browser.'
          : 'Only you can see this list. Publish to let friends view it.'}</span>
        <span role="status" className="muted">
          {error ? <span className="error">{error} <button className="link" onClick={() => save(rows)}>Retry</button></span>
            : saving ? 'Saving…' : ranked.size + ' of ' + games.length + ' ranked'}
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
            {visibleRows.map((row, index) => (
              <div key={index} className="tier-rank" {...zone(index)}>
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
                  {row.ids.map(id => tile(library.get(id)!))}
                </div>
              </div>
            ))}
          </div>
          {rows.length < 12 && (editing === rows.length ?
            <TierEditor save={rename} cancel={() => setEditing(undefined)}/> :
            <button className="tier-action" onClick={() => setEditing(rows.length)}><Plus size={15}/>Add tier</button>
          )}
        </div>
        <div className="tier-pool" {...zone(-1)}>
          <div className="row">
            <h3>Unranked</h3><span className="muted">{pool.length}</span>
            {query || filter ? <button className="tier-action" onClick={() => filterPool('', '')}>Clear filters</button>
              : pool.length > 0 && <span className="muted push">Choose a cover to rank</span>}
          </div>
          <div className="tier-tools">
            <div className="search">
              <Search size={15}/>
              <input aria-label="Search unranked games" placeholder="Search" value={query}
                onChange={event => filterPool(event.target.value, filter)} />
              {query && <button aria-label="Clear search" onClick={() => filterPool('', filter)}><X size={14}/></button>}
            </div>
            <Dropdown label="Filter unranked games" value={filter} options={filters}
              onChange={value => filterPool(query, value)}/>
          </div>
          <motion.div layoutScroll className="tier-scroll" ref={tray} role="region" aria-label="Unranked games" tabIndex={0}>
            <div className="tier-games">{pool.slice(0, limit).map(tile)}</div>
            {pool.length > limit && <button className="btn wide" onClick={() => setLimit(limit + 72)}>Show more</button>}
            {!pool.length && <p className="muted">
              {ranked.size === games.length ? <>
                {games.length ? 'All games ranked. ' : 'No games yet. '}
                <button className="link" onClick={add}>Add a game</button>
              </> : 'No matching games.'}
            </p>}
          </motion.div>
        </div>
      </div>

      {visibilityOpen && <VisibilityDialog published={!!shareId} close={() => setVisibilityOpen(false)}
        signIn={guest ? signIn : undefined} ranked={ranked.size} saving={saving} failed={!!error}
        onVisibility={id => {
          setShareId(id)
          setVisibilityOpen(false)
          onVisibility(id)
        }}/>}

      {selected && <ChooseRank game={selected} rows={visibleRows} move={move} close={() => setSelected(undefined)}/>}
    </section>
  )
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
  game: Game
  rows: TierRow[]
  move: (id: string, tier: number, before?: string) => void
  close: () => void
}

function ChooseRank({ game, rows, move, close }: RankProps) {
  const rank = rows.findIndex(row => row.ids.includes(game.id))
  const position = rows[rank]?.ids.indexOf(game.id)

  return (
    <Modal close={close}>
      <div className="stack tier-choose">
        <div className="row">
          <span className="mini"><Cover game={game}/></span>
          <div>
            <h2 id="dialog-title">{game.title}</h2>
            <p className="muted row">
              <span>{game.platform}</span>
              <span>{rank < 0 ? 'Unranked' : rows[rank].label}</span>
              {rank >= 0 && <span>{position + 1} of {rows[rank].ids.length}</span>}
            </p>
          </div>
        </div>
        <div className="tier-choices" role="group" aria-label="Choose a tier">
          {rows.map((row, index) => (
            <button className="tier-label" key={index} aria-pressed={rank === index} data-long={row.label.length > 8}
              onClick={() => {
                if (rank !== index) move(game.id, index)
                close()
              }}>{row.label}</button>
          ))}
        </div>
        {rank >= 0 && <>
          <div className="row">
            <button className="btn wide" disabled={position === 0} onClick={() => move(game.id, rank, rows[rank].ids[position - 1])}>
              <ArrowLeft size={15}/>Move left
            </button>
            <button className="btn wide" disabled={position === rows[rank].ids.length - 1}
              onClick={() => move(game.id, rank, rows[rank].ids[position + 2])}>Move right<ArrowRight size={15}/></button>
          </div>
          <button className="link" onClick={() => {move(game.id, -1); close()}}>Move to unranked</button>
        </>}
      </div>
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
      {board === undefined ? <p role="status" className="muted">Loading tier list…</p> : !board ? (
        <div className="stack">
          <h1>Tier list unavailable</h1>
          <p className="muted">Check the address or ask the owner if this list is still public.</p>
          <a className="link" href="/">Go to backlog</a>
        </div>
      ) : (
        <section className="tiers">
          <h1>Tier list</h1>
          <p className="muted">By {board.author}</p>
          <div className="tier-board">
            {board.rows.map((row, index) => (
              <div className="tier-rank" key={index}>
                <h2 className="tier-label" data-long={row.label.length > 2}>{row.label}</h2>
                <div className="tier-slots">
                  {row.games.map((game, position) => (
                    <figure key={position} aria-label={gameLabel(game)} title={gameLabel(game)}>
                      <span className="tier-game"><Cover game={game}/></span>
                      <figcaption>{game.title}<span>{game.platform}</span></figcaption>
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
