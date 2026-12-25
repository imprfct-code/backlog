import { useEffect, useRef, useState, type DragEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, Pencil, Plus, RotateCcw, Search, Share2, X } from 'lucide-react'
import { statuses, withoutGames, type Game, type TierRow } from '../shared'
import { api } from './api'
import { Cover, Modal } from './ui'
import './tier.css'

type Props = { games: Game[]; guest: boolean; add: () => void; signIn: () => void }
type SavedBoard = { rows: TierRow[]; shareId: string | null }
type PublicBoard = {
  author: string
  rows: { label: string; games: Pick<Game, 'title' | 'cover' | 'platform'>[] }[]
}
type Drop = { tier: number; before?: string }

const guestKey = 'backlog.guest.tiers'
const defaultRows = (): TierRow[] => ['S', 'A', 'B', 'C', 'D', 'F'].map(label => ({ label, ids: [] }))
let pendingSave = Promise.resolve()

export function clearGuestRankings(ids: Set<string>) {
  const saved = localStorage.getItem(guestKey)
  if (saved) localStorage.setItem(guestKey, JSON.stringify(withoutGames(JSON.parse(saved), ids)))
}

async function loadBoard(guest: boolean): Promise<SavedBoard> {
  if (guest) return { rows: JSON.parse(localStorage.getItem(guestKey) ?? '[]'), shareId: null }
  await pendingSave
  return api<SavedBoard>('/api/tiers')
}

export function TierList({ games, guest, add, signIn }: Props) {
  const [saved, setSaved] = useState<TierRow[]>()
  const [saving, setSaving] = useState(false)
  const [shareId, setShareId] = useState<string | null>(null)
  const [sharing, setSharing] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [editing, setEditing] = useState<number>()
  const [reset, setReset] = useState(false)
  const [selected, setSelected] = useState<Game>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [limit, setLimit] = useState(72)
  const [drop, setDrop] = useState<Drop>()
  const dragging = useRef('')

  useEffect(() => {
    let active = true
    setSaved(undefined)
    setError('')
    loadBoard(guest).then(({ rows, shareId }) => {
      if (!active) return
      setSaved(rows.length ? rows : defaultRows())
      setShareId(shareId)
    }).catch(() => {
      if (active) setError('Could not load your rankings.')
    })
    return () => { active = false }
  }, [guest, retry])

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

  if (!saved) return error ? (
    <div className="row"><span className="error">{error}</span>
      <button className="link" onClick={() => setRetry(retry + 1)}>Try again</button>
    </div>
  ) : <p className="muted">Loading rankings…</p>

  const library = new Map(games.map(game => [game.id, game]))
  const rows = saved.map(row => ({ ...row, ids: row.ids.filter(id => library.has(id)) }))
  const ranked = new Set(rows.flatMap(row => row.ids))
  const search = query.trim().toLowerCase()
  const pool = games.filter(game => !ranked.has(game.id) && game.title.toLowerCase().includes(search) &&
    (filter === 'Favorites' ? game.favorite : !filter || game.status === filter))

  function move(id: string, tier: number, before?: string) {
    if (id === before || (tier === -1 && !ranked.has(id))) return
    save(rows.map((row, index) => {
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
    const ids = rows[tier].ids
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
    const title = game.title + ' · ' + game.platform
    return (
      <button key={game.id} className="tier-game" title={title} aria-label={'Rank ' + title}
        data-game={game.id} data-before={drop?.before === game.id} draggable
        onClick={() => setSelected(game)} onDragEnd={endDrag}
        onDragStart={event => {
          dragging.current = game.id
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', game.id)
        }}>
        <Cover game={game}/>
      </button>
    )
  }

  return (
    <section className="tiers">
      <div className="tier-top row">
        <span className="muted">Drag games or select a cover to rank it.</span>
        <span role="status" className="muted">
          {error ? <span className="error">{error} <button className="link" onClick={() => save(rows)}>Retry</button></span>
            : saving ? 'Saving…' : ranked.size + ' of ' + games.length + ' ranked'}
        </span>
        <button className="tier-action" onClick={() => setReset(true)}><RotateCcw size={14}/>Reset</button>
        <button className="btn" aria-haspopup="dialog" onClick={() => setSharing(true)}>
          <Share2 size={14}/>{shareId ? 'Shared' : 'Share'}
        </button>
      </div>
      <div className="tier-layout">
        <div>
          <div className="tier-board">
            {rows.map((row, index) => (
              <div key={index} className="tier-rank" {...zone(index)}>
                <button className="tier-label" title="Edit tier" aria-label={'Edit tier ' + row.label}
                  data-long={row.label.length > 2} onClick={() => setEditing(index)}>
                  {row.label}<Pencil size={11}/>
                </button>
                <div className="tier-slots" role="group" aria-label={row.label + ' tier'}>
                  {row.ids.map(id => tile(library.get(id)!))}
                </div>
              </div>
            ))}
          </div>
          {rows.length < 12 && <button className="tier-action" onClick={() => setEditing(rows.length)}>
            <Plus size={15}/>Add tier
          </button>}
        </div>
        <div className="tier-pool" {...zone(-1)}>
          <div className="row">
            <h3>Unranked</h3><span className="muted">{games.length - ranked.size}</span>
            {(query || filter) && <button className="tier-action" onClick={() => {setQuery(''); setFilter('')}}>Clear filters</button>}
          </div>
          <div className="row">
            <div className="search">
              <Search size={15}/>
              <input aria-label="Search unranked games" placeholder="Search games" value={query}
                onChange={event => {setQuery(event.target.value); setLimit(72)}} />
              {query && <button aria-label="Clear search" onClick={() => setQuery('')}><X size={14}/></button>}
            </div>
            <select aria-label="Filter unranked games" value={filter} onChange={event => {setFilter(event.target.value); setLimit(72)}}>
              <option value="">All games</option>
              {['Favorites', ...statuses].map(option => <option key={option}>{option}</option>)}
            </select>
          </div>
          <div className="tier-scroll">
            <div className="tier-games">{pool.slice(0, limit).map(tile)}</div>
            {pool.length > limit && <button className="btn wide" onClick={() => setLimit(limit + 72)}>Show more</button>}
            {!pool.length && <p className="muted">
              {ranked.size === games.length ? <>
                {games.length ? 'All games ranked. ' : 'No games yet. '}
                <button className="link" onClick={add}>Add a game</button>
              </> : 'No matching games.'}
            </p>}
          </div>
        </div>
      </div>

      {sharing && <ShareDialog shareId={shareId} setShareId={setShareId} close={() => setSharing(false)}
        signIn={guest ? signIn : undefined} ranked={ranked.size} saving={saving} failed={!!error}/>}

      {selected && <ChooseRank game={selected} rows={rows} move={move} close={() => setSelected(undefined)}/>}

      {editing !== undefined && <Modal close={() => setEditing(undefined)}>
        <form className="stack" onSubmit={event => {
          event.preventDefault()
          const label = String(new FormData(event.currentTarget).get('label')).trim()
          if (!label) return
          const next = [...rows]
          next[editing] = { label, ids: rows[editing]?.ids ?? [] }
          save(next)
          setEditing(undefined)
        }}>
          <h2 id="dialog-title">{rows[editing] ? 'Edit tier' : 'Add tier'}</h2>
          <label className="field">Tier name
            <input name="label" defaultValue={rows[editing]?.label} required maxLength={32} pattern=".*\S.*"/>
          </label>
          <button className="btn primary">Save tier</button>
          {rows[editing] && rows.length > 1 && <button type="button" className="link" onClick={() => {
            save(rows.filter((_, index) => index !== editing))
            setEditing(undefined)
          }}>Remove tier{rows[editing].ids.length > 0 && ' and unrank its games'}</button>}
        </form>
      </Modal>}

      {reset && <Modal close={() => setReset(false)}>
        <div className="stack">
          <h2 id="dialog-title">Reset tier list?</h2>
          <p>Restore the six default tiers and move all games to Unranked. Your library will stay the same.</p>
          {shareId && <p className="muted">Your public link will stay active.</p>}
          <button className="btn danger" onClick={() => {save(defaultRows()); setReset(false)}}>Reset tier list</button>
          <button className="link" onClick={() => setReset(false)}>Cancel</button>
        </div>
      </Modal>}
    </section>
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
        <h2 id="dialog-title">{game.title}</h2>
        <p className="muted">{game.platform} · {rank < 0 ? 'Unranked' : rows[rank].label + ' · ' + (position + 1) + ' of ' + rows[rank].ids.length}</p>
        <div className="tier-choices">
          {rows.map((row, index) => (
            <button className="tier-label" key={index} aria-pressed={rank === index}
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

function LocalLinkHint() {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return null
  return <p className="muted">This link only works on this device while the local server is running.</p>
}

function tierLink(id: string) {
  return location.origin + '/tier/' + encodeURIComponent(id)
}

function CopyLink({ url, showUrl = false }: { url: string; showUrl?: boolean }) {
  const [status, setStatus] = useState<'copied' | 'manual'>()
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('copied')
    } catch {
      setStatus('manual')
    }
  }

  return (
    <div className="tier-copy">
      {(showUrl || status === 'manual') && <input aria-label="Tier list link" readOnly value={url}
        onFocus={event => event.target.select()} onClick={event => event.currentTarget.select()}/>}
      <button className="btn" onClick={copy} aria-live="polite">
        {status === 'copied' ? <><Check size={15}/>Copied</> : <><Copy size={15}/>Copy link</>}
      </button>
      {status === 'manual' && <p role="status" className="muted">Select the link and copy it manually.</p>}
    </div>
  )
}

type ShareProps = {
  shareId: string | null
  setShareId: (id: string | null) => void
  close: () => void
  signIn?: () => void
  ranked: number
  saving: boolean
  failed: boolean
}

function ShareDialog({ shareId, setShareId, close, signIn, ranked, saving, failed }: ShareProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const url = shareId && tierLink(shareId)

  async function toggleSharing() {
    setError('')
    setBusy(true)
    try {
      await pendingSave
      if (shareId) {
        await api('/api/tiers/share', 'DELETE')
        setShareId(null)
        close()
      } else {
        const result = await api<{ shareId: string }>('/api/tiers/share', 'POST')
        setShareId(result.shareId)
      }
    } catch {
      setError('Could not change sharing. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal close={() => { if (!busy) close() }}>
      <div className="stack">
        <h2 id="dialog-title">Share tier list</h2>
        {signIn ? <>
          <p>Sign in to publish a tier list. Guest rankings stay on this device.</p>
          <button className="btn primary" onClick={() => {close(); signIn()}}>Sign in</button>
        </> : <>
          <p>Anyone with the link can see your display name, tier names, ranked games and platforms. The link shows future changes too.</p>
          <LocalLinkHint/>
          {url ? <>
            <CopyLink url={url} showUrl/>
            <div className="row tier-share-actions">
              <a className="link" href={url} target="_blank" rel="noreferrer">View tier list <ExternalLink size={14}/></a>
              <button className="btn danger" disabled={busy} onClick={toggleSharing}>Revoke link</button>
            </div>
          </> : <>
            {!ranked && <p className="muted">Rank at least one game before publishing.</p>}
            {failed && <p className="error">Save your rankings before publishing.</p>}
            <button className="btn primary" disabled={busy || saving || failed || !ranked} onClick={toggleSharing}>
              {saving ? 'Saving…' : 'Publish tier list'}
            </button>
          </>}
          {error && <p role="alert" className="error">{error}</p>}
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
      <header className="row">
        <a href="/" className="brand" aria-label="Back to backlog"><img src="/mark.svg" alt=""/>backlog</a>
        {board && <><CopyLink url={tierLink(id)}/><LocalLinkHint/></>}
      </header>
      {board === undefined ? <p role="status" className="muted">Loading tier list…</p> : !board ? (
        <div className="stack">
          <h1>Tier list unavailable</h1>
          <p className="muted">Check the link or ask the owner if they still share this list.</p>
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
                    <figure key={position} aria-label={game.title + ' · ' + game.platform} title={game.title + ' · ' + game.platform}>
                      <span className="tier-game"><Cover game={game}/></span>
                      <figcaption>{game.title}</figcaption>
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
