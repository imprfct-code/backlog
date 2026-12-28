import { useEffect, useState, type CSSProperties } from 'react'
import {
  ArrowDown, ArrowUp, Check, ChevronRight, Copy, Eye, ImageUp, ListOrdered, Pencil, Plus, Settings, X,
} from 'lucide-react'
import { scenes, showcaseLimit, type PlayerProfile, type ProfileGame, type ProfileSettings } from '../profile'
import type { Game, User } from '../shared'
import { api } from './api'
import { Avatar } from './Avatar'
import { compress } from './Background'
import { Review } from './Feed'
import { matchesTitle } from './games'
import { Cover, Modal, PlatformIcon, tiltCover } from './ui'
import './profile.css'

type Props = {
  username: string
  games: Game[]
  user?: User | null
  account: () => void
}

function ProfileRow({title, games}: {title: string, games: ProfileGame[]}) {
  if (!games.length) return null
  return <section>
    <h2>{title}</h2>
    <div className="showcase">
      {games.map((game, index) => <figure key={index}>
        <span className="poster" onPointerMove={tiltCover}><Cover game={game}/></span>
        <figcaption><bdi>{game.title}</bdi><span className="platform"><PlatformIcon platform={game.platform}/></span></figcaption>
      </figure>)}
    </div>
  </section>
}

function ProfilePage({player, actions}: {player: PlayerProfile, actions?: React.ReactNode}) {
  const {settings, reviews, username} = player
  const [limit, setLimit] = useState(10)
  const banner = settings.banner === 'custom' ? player.bannerUrl : scenes.find(scene => scene.id === settings.banner)?.url
  return <div className="profile-page" style={{'--accent': settings.accent} as CSSProperties}>
    <header className="profile-banner">
      {banner && <img src={banner} alt="" style={{objectPosition: 'center ' + settings.position + '%'}}/>}
      <Avatar user={player}/>
      <div className="identity">
        <h1 dir="auto">{player.name}</h1>
        <span>@{username}</span>
        {settings.headline && <p dir="auto">{settings.headline}</p>}
      </div>
    </header>
    <div className="profile-links">
      {settings.showTier && player.hasTier && <a href={'/tier-list/' + username} className="row">
        <ListOrdered size={18}/>Tier list<ChevronRight size={15}/>
      </a>}
      {actions}
    </div>
    {settings.bio && <p className="profile-bio" dir="auto">{settings.bio}</p>}
    {settings.sections.map(section => {
      if (section === 'Showcase') return <ProfileRow key={section} title={settings.showcaseTitle || section} games={player.showcase}/>
      if (section === 'Now playing') return settings.showPlaying && <ProfileRow key={section} title={section} games={player.playing}/>
      return <section className="profile-reviews" key={section}>
        <h2>Reviews</h2>
        {!reviews.length && <p className="muted">No public reviews yet.</p>}
        {reviews.slice(0, limit).map((review, index) => <Review key={index} review={review} byline={false}/>)}
        {limit < reviews.length && <button className="link" onClick={() => setLimit(limit + 10)}>More reviews</button>}
      </section>
    })}
  </div>
}

const tabs = ['Profile', 'Design', 'Showcase', 'Layout'] as const
const colors = {Peach: '#ffab9d', Gold: '#ffcf83', Mint: '#80dcb7', Sky: '#91caff', Violet: '#ccaaff', Pink: '#ffacd4'}

function move<T>(items: T[], from: number, to: number) {
  const next = [...items]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

function MoveButtons({label, index, length, reorder}: {
  label: string, index: number, length: number, reorder: (to: number) => void
}) {
  return <>
    <button className="icon-btn" disabled={!index} aria-label={'Move ' + label + ' up'} onClick={() => reorder(index - 1)}>
      <ArrowUp size={16}/>
    </button>
    <button className="icon-btn" disabled={index === length - 1} aria-label={'Move ' + label + ' down'} onClick={() => reorder(index + 1)}>
      <ArrowDown size={16}/>
    </button>
  </>
}

type EditorProps = {
  player: PlayerProfile
  user: User
  games: Game[]
  close: () => void
  saved: () => void
}

function Editor({player, user, games, close, saved}: EditorProps) {
  const [draft, setDraft] = useState(player.settings)
  const [tab, setTab] = useState<typeof tabs[number]>('Profile')
  const [query, setQuery] = useState('')
  const [image, setImage] = useState<string>()
  const [bannerUrl, setBannerUrl] = useState(player.bannerUrl)
  const [preview, setPreview] = useState(false)
  const [reset, setReset] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const chosen = draft.showcase.flatMap(id => games.find(game => game.id === id) ?? [])
  const available = games.filter(game => !draft.showcase.includes(game.id) && matchesTitle(game.title, query))
  const [limit, setLimit] = useState(24)

  useEffect(() => () => {
    if (bannerUrl?.startsWith('blob:')) URL.revokeObjectURL(bannerUrl)
  }, [bannerUrl])

  function change(update: Partial<ProfileSettings>) {
    setDraft(previous => ({...previous, ...update}))
  }

  async function upload(file: File) {
    setError('')
    setBusy(true)
    try {
      const encoded = await compress(file)
      const bytes = Uint8Array.from(atob(encoded.split(',')[1]), char => char.charCodeAt(0))
      setImage(encoded)
      setBannerUrl(URL.createObjectURL(new Blob([bytes], {type: 'image/jpeg'})))
      change({banner: 'custom'})
    } catch (error) {
      setError((error as Error).message)
    } finally { setBusy(false) }
  }

  async function submit() {
    setError('')
    setBusy(true)
    try {
      if (reset) await api('/api/profile', 'DELETE')
      else await api('/api/profile', 'PUT', {...draft, image: draft.banner === 'custom' ? image : undefined})
      saved()
    } catch (error) {
      setError((error as Error).message)
      setBusy(false)
    }
  }

  const full = chosen.length >= showcaseLimit
  return <Modal close={() => {if (!busy) close()}}>
    <div className="stack profile-editor" data-preview={preview}>
      <h2 id="dialog-title">{reset ? 'Reset public page?' : preview ? 'Visitor preview' : 'Edit profile'}</h2>
      {reset ? <p>Remove your bio, artwork and showcase. Public reviews and shared tier lists stay public.</p> :
        preview ? <ProfilePage player={{...player, settings: draft, bannerUrl, avatar: draft.showAvatar ? user.avatar : null,
          showcase: chosen, playing: games.filter(game => game.status === 'Playing')}}/> : <>
          <div className="profile-tabs">
            {tabs.map(item => <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}
          </div>
          <div className="stack profile-fields" key={tab}>
            {tab === 'Profile' && <>
              <div className="row">
                <Avatar user={{name: user.name, avatar: draft.showAvatar ? user.avatar : null}}/>
                <strong>{user.name}</strong>
              </div>
              {user.avatar && <label className="row">
                <input type="checkbox" checked={draft.showAvatar} onChange={event => change({showAvatar: event.target.checked})}/>
                Show my current avatar publicly
              </label>}
              <label className="field">Headline
                <input placeholder="A line under your name" value={draft.headline} maxLength={80}
                  onChange={event => change({headline: event.target.value})}/>
              </label>
              <label className="field">About me
                <textarea placeholder="What do you love playing?" rows={4} value={draft.bio} maxLength={600}
                  onChange={event => change({bio: event.target.value})}/>
              </label>
              <p className="muted">Saved changes are public. Edit your name, username and avatar in account settings.</p>
              {player.published && <button className="link" onClick={() => setReset(true)}>Reset public page</button>}
            </>}
            {tab === 'Design' && <>
              <h3>Banner</h3>
              <div className="banner-options">
                {scenes.map(scene => <button key={scene.id} aria-pressed={draft.banner === scene.id} onClick={() => change({banner: scene.id})}>
                  {scene.url && <img src={scene.url} alt=""/>}<span>{scene.name}</span>
                </button>)}
                {bannerUrl && <button aria-pressed={draft.banner === 'custom'} onClick={() => change({banner: 'custom'})}>
                  <img src={bannerUrl} alt=""/><span>Custom</span>
                </button>}
              </div>
              <label className="btn banner-upload"><ImageUp size={16}/>Upload banner
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={busy}
                  onChange={event => {
                    const file = event.target.files?.[0]
                    if (file) void upload(file)
                    event.target.value = ''
                  }}/>
              </label>
              {draft.banner !== 'plain' && <label className="field">Vertical position
                <input type="range" min={0} max={100} value={draft.position} onChange={event => change({position: Number(event.target.value)})}/>
              </label>}
              <h3>Accent color</h3>
              <div className="row profile-colors">
                {Object.entries(colors).map(([name, color]) =>
                  <button key={name} aria-label={name} aria-pressed={draft.accent === color}
                    style={{background: color}} onClick={() => change({accent: color})}>
                    {draft.accent === color && <Check size={18}/>}
                  </button>)}
              </div>
            </>}
            {tab === 'Showcase' && <>
              <label className="field">Showcase title
                <input value={draft.showcaseTitle} maxLength={50} placeholder="Showcase" onChange={event => change({showcaseTitle: event.target.value})}/>
              </label>
              <p className="muted">Pick up to {showcaseLimit} games. Visitors see the title, cover and platform.</p>
              {chosen.map((game, index) => <div className="row showcase-item" key={game.id}>
                <span className="mini"><Cover game={game}/></span>
                <span><bdi>{game.title}</bdi><small>{game.platform}</small></span>
                <MoveButtons label={game.title} index={index} length={chosen.length}
                  reorder={to => change({showcase: move(draft.showcase, index, to)})}/>
                <button className="icon-btn" aria-label={'Remove ' + game.title} onClick={() =>
                  change({showcase: draft.showcase.filter(id => id !== game.id)})}><X size={16}/></button>
              </div>)}
              {!full && <>
                <input type="search" aria-label="Find games" placeholder="Find games" value={query}
                  onChange={event => {setQuery(event.target.value); setLimit(24)}}/>
                <div className="results">
                  {available.slice(0, limit).map(game => <button key={game.id}
                    onClick={() => change({showcase: [...draft.showcase, game.id]})}>
                    <span className="mini"><Cover game={game}/></span>
                    <bdi>{game.title}</bdi><small className="muted push">{game.platform}</small><Plus size={16}/>
                  </button>)}
                  {!available.length && <p className="muted">No more matching games.</p>}
                  {available.length > limit && <button className="link" onClick={() => setLimit(limit + 24)}>Show more games</button>}
                </div>
              </>}
            </>}
            {tab === 'Layout' && <>
              <h3>Section order</h3>
              {draft.sections.map((section, index) => <div className="row showcase-item" key={section}>
                <span>{section}</span>
                <MoveButtons label={section} index={index} length={draft.sections.length}
                  reorder={to => change({sections: move(draft.sections, index, to)})}/>
              </div>)}
              <label className="row"><input type="checkbox" checked={draft.showPlaying}
                onChange={event => change({showPlaying: event.target.checked})}/>Show what I’m playing</label>
              <p className="muted">Automatically updates when a game enters or leaves Playing.</p>
              <label className="row"><input type="checkbox" checked={draft.showTier}
                onChange={event => change({showTier: event.target.checked})}/>Link to my tier list when public</label>
            </>}
          </div>
        </>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row profile-save">
        {reset ? <button className="link" onClick={() => setReset(false)} disabled={busy}>Cancel</button> :
          <button className="tool" onClick={() => setPreview(!preview)} disabled={busy}>
            {preview ? <><Pencil size={16}/>Back to edit</> : <><Eye size={16}/>Preview</>}
          </button>}
        <button className={'btn push ' + (reset ? 'danger' : 'primary')} disabled={busy} onClick={submit}>
          {reset ? 'Reset page' : 'Save profile'}
        </button>
      </div>
    </div>
  </Modal>
}

export default function Profile({username, games, user, account}: Props) {
  const [player, setPlayer] = useState<PlayerProfile>()
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [revision, setRevision] = useState(0)
  const [copied, setCopied] = useState(false)
  const owner = user?.username === username
  useEffect(() => {
    let active = true
    api<PlayerProfile>('/api/public/profiles/' + encodeURIComponent(username))
      .then(result => { if (active) setPlayer(result) })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [username, revision, user?.avatar])
  if (error) return <div className="empty stack">
    <h2>Profile unavailable</h2>
    <p>{error}</p>
    <button className="link" onClick={() => {setError(''); setRevision(revision + 1)}}>Try again</button>
  </div>
  if (!player) return <p className="muted" role="status">Loading profile…</p>
  const link = location.origin + '/profile/' + username
  return <>
    <ProfilePage player={player} actions={<div className="row push">
      {player.published && <button className="tool" onClick={async () => {
        try {
          await navigator.clipboard.writeText(link)
          setCopied(true)
          setTimeout(() => setCopied(false), 2500)
        } catch { window.prompt('Copy profile link', link) }
      }}><Copy size={15}/>{copied ? 'Copied' : 'Share'}</button>}
      {owner && <>
        <button className="btn" onClick={() => setEditing(true)}><Pencil size={15}/>Edit profile</button>
        <button className="icon-btn" aria-label="Account settings" title="Account settings" onClick={account}><Settings size={18}/></button>
      </>}
    </div>}/>
    {owner && editing && <Editor games={games} user={user} player={player} close={() => setEditing(false)}
      saved={() => { setEditing(false); setRevision(revision + 1) }}/>}
  </>
}
