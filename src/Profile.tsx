import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowUpRight, Check, Clock3, Copy, Eye, Heart, ImageIcon, Link, ListOrdered, LockKeyhole, Pencil, Plus, Settings, Trophy,
} from 'lucide-react'
import {
  highlights, profileWidgets, scenes, steamLink, psnLink, type PlayerProfile, type ProfileGame, type ProfileSettings, type Widget,
} from '../profile'
import type { Game, User } from '../shared'
import { api } from './api'
import { Avatar, AvatarPicker, type AvatarChoice } from './Avatar'
import { compress } from './Background'
import type { ImportSettings } from './Connections'
import { Review } from './Feed'
import { GameLink } from './GameInfo'
import { Artwork, Links, Order, ShowcaseEditor } from './ProfileTools'
import { Cover, PlatformIcon, tiltCover } from './ui'
import './profile.css'

type Props = {
  username: string
  games: Game[]
  user?: User | null
  account: () => void
  refresh: () => Promise<void>
}

type Rank = {label: string, games: {title: string, cover: string, platform: string | null}[]}
const icons = {'Top tier': ListOrdered, 'Most played': Clock3, 'Trophy case': Trophy, Favorites: Heart}
const hints = {
  'Top tier': 'First row of your public tier list',
  'Most played': 'Three games and your playtime',
  'Trophy case': 'Your best achievement progress',
  Favorites: 'Up to six games you love',
}

function GameRow({games}: {games: ProfileGame[]}) {
  return <div className="showcase">
    {games.map((game, index) => <GameLink key={index} game={game}>
      <span className="poster" onPointerMove={tiltCover}><Cover game={game}/></span>
      <span className="showcase-caption"><bdi>{game.title}</bdi><span className="platform"><PlatformIcon platform={game.platform}/></span></span>
    </GameLink>)}
  </div>
}

function Widgets({settings, data, rank, hasTier, change}: {
  settings: ProfileSettings
  data: PlayerProfile['highlights']
  rank?: Rank
  hasTier: boolean
  change?: (fields: Partial<ProfileSettings>) => void
}) {
  const [adding, setAdding] = useState(false)
  const widgets = settings.widgets.filter(widget => widget !== 'Top tier' || hasTier)
  const available = profileWidgets.filter(widget => !widgets.includes(widget) && (widget !== 'Top tier' || hasTier))
  const update = (widgets: Widget[]) => change?.({widgets})
  return <aside className="profile-widgets">
    {widgets.map((widget, index) => {
      const items = data[widget]
      const Icon = icons[widget]
      const tier = widget === 'Top tier'
      if (!change && !(tier ? rank : items?.length)) return null
      return <section key={widget} className="player-widget">
        <header>
          <h2><Icon size={18}/>{widget}</h2>
          {change && <Order items={widgets} label={widget} index={index} update={update}
            remove={() => update(widgets.filter(value => value !== widget))}/>}
        </header>
        {tier && rank ? <div className="top-tier">
          <strong>{rank.label}</strong>
          {rank.games.slice(0, 4).map((game, i) =>
            <GameLink game={game} key={i} className="poster"><Cover game={game}/></GameLink>)}
        </div> : items?.length ? widget === 'Favorites' ? <GameRow games={items}/> :
          items.map((game, i) => <GameLink key={i} game={game} className="widget-game">
            <span className="mini"><Cover game={game}/></span>
            <span><bdi>{game.title}</bdi><small>{game.platform}</small></span>
            <strong>{game.value}</strong>
          </GameLink>) : <p className="muted">Nothing to show yet. This widget stays hidden until there are games.</p>}
      </section>
    })}
    {change && available.length > 0 && <div className="widget-chooser">
      <button className="tool" aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus size={17}/>Add widget</button>
      {adding && available.map(widget => {
        const Icon = icons[widget]
        return <button key={widget} onClick={() => {update([...widgets, widget]); setAdding(false)}}>
          <Icon size={18}/><span>{widget}<small>{hints[widget]}</small></span>
        </button>
      })}
    </div>}
  </aside>
}

function useImage(source?: string) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!source) {
      setUrl(undefined)
      return
    }
    const bytes = Uint8Array.from(atob(source.split(',')[1]), char => char.charCodeAt(0))
    const address = URL.createObjectURL(new Blob([bytes], {type: 'image/jpeg'}))
    setUrl(address)
    return () => URL.revokeObjectURL(address)
  }, [source])
  return url
}

type Draft = ProfileSettings & {name: string, avatarChoice?: AvatarChoice | null, image?: string}

function Player({player, games, user, account, saved}: Omit<Props, 'username' | 'refresh'> & {
  player: PlayerProfile, saved: () => Promise<void>
}) {
  const {username, reviews, hasTier} = player
  const [draft, setDraft] = useState<Draft>()
  const [rank, setRank] = useState<Rank>()
  const [profiles, setProfiles] = useState<ImportSettings['profiles']>()
  const [preview, setPreview] = useState(false)
  const [panel, setPanel] = useState<'art' | 'links'>()
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [limit, setLimit] = useState(10)
  const owner = user?.username === username
  const editing = !!draft && !preview
  const settings = draft ?? player.settings
  const choice = draft?.avatarChoice
  const uploadUrl = useImage(choice && 'image' in choice ? choice.image : undefined)
  const custom = useImage(draft?.image) ?? player.bannerUrl
  const background = settings.banner === 'custom' ? custom : scenes.find(scene => scene.id === settings.banner)?.url
  const avatar = choice === undefined ? user?.avatar : choice === null ? null :
    'gameId' in choice ? games.find(game => game.id === choice.gameId)?.cover :
    'preset' in choice ? '/avatars/' + choice.preset + '.svg' : uploadUrl
  const displayAvatar = !owner ? player.avatar : preview && !settings.showAvatar ? null : avatar
  const showcase = draft ? settings.showcase.flatMap(id => games.find(game => game.id === id) ?? []) : player.showcase
  const playing = draft ? games.filter(game => game.status === 'Playing') : player.playing
  const connected = owner && !draft ? profiles : undefined
  const links = {Steam: steamLink(settings.steam || connected?.Steam || ''), PSN: psnLink(settings.psn || connected?.PSN || '')}
  const invalid = settings.steam && !links.Steam ? 'Enter a Steam profile URL, custom name or SteamID64.' :
    settings.psn && !links.PSN ? 'Enter a valid PSN online ID.' : ''
  const sections = settings.sections.filter(section => section !== 'Now playing' || settings.showPlaying)

  useEffect(() => {
    if (!hasTier) return
    let active = true
    api<{rows: Rank[]}>('/api/public/tiers/' + username).then(({rows}) => {
      if (active) setRank(rows.find(row => row.games.length))
    }).catch(() => {})
    return () => { active = false }
  }, [username, hasTier])

  useEffect(() => {
    if (!owner) return
    api<ImportSettings>('/api/import').then(data => setProfiles(data.profiles)).catch(() => {})
  }, [owner])

  function change(update: Partial<Draft>) {
    setDraft(current => current && {...current, ...update})
    setError('')
  }

  function cancel() {
    setDraft(undefined)
    setPanel(undefined)
    setError('')
    setPreview(false)
  }

  async function upload(file: File) {
    setBusy(true)
    try {
      change({image: await compress(file), banner: 'custom'})
    } catch (err) {
      setError((err as Error).message)
    } finally { setBusy(false) }
  }

  async function submit(reset = false) {
    if (!draft || busy) return
    if (reset && !window.confirm('Remove your profile artwork, links and showcase? Your account, public reviews and tier list will stay.')) return
    if (!reset && invalid) {
      setPanel('links')
      setPreview(false)
      setError(invalid)
      return
    }
    setBusy(true)
    setError('')
    try {
      if (reset) await api('/api/profile', 'DELETE')
      else await api('/api/profile', 'PUT', {...draft, image: draft.banner === 'custom' ? draft.image : undefined})
      await saved()
      cancel()
    } catch (err) {
      setError((err as Error).message)
    } finally { setBusy(false) }
  }

  async function share() {
    const link = location.origin + '/profile/' + username
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch { window.prompt('Copy profile link', link) }
  }

  return <div className="profile-page" data-editing={editing} style={{'--accent': settings.accent} as CSSProperties}>
    {createPortal(<div className="profile-scene" aria-hidden="true">
      {background && <img src={background} alt="" style={{objectPosition: settings.position + '% ' + settings.position + '%'}}/>}
    </div>, document.body)}
    <div className="profile-toolbar">
      {editing ? <button className="tool" aria-expanded={panel === 'art'} onClick={() => setPanel(panel === 'art' ? undefined : 'art')}>
        <ImageIcon size={16}/>Background & color
      </button> : !preview && <>
        {player.published && <button className="tool" onClick={share}><Copy size={15}/>{copied ? 'Copied' : 'Share'}</button>}
        {owner && <>
          <button className="tool" onClick={() => setDraft({...player.settings, name: player.name})}><Pencil size={15}/>Edit profile</button>
          <button className="icon-btn" aria-label="Account settings" title="Account settings" onClick={account}><Settings size={18}/></button>
        </>}
      </>}
    </div>
    {editing && panel === 'art' && <Artwork settings={settings} change={change} upload={upload} custom={custom}/>}
    <header className="profile-identity">
      {editing && user ? <AvatarPicker user={{...user, avatar}} games={games} profiles={profiles}
        onPick={avatarChoice => change({avatarChoice, showAvatar: !!avatarChoice})}/> :
        <Avatar user={{name: draft?.name || player.name, avatar: displayAvatar}}/>}
      <div className="identity">
        {editing ? <input className="edit-name" aria-label="Display name" value={draft.name} maxLength={50}
          placeholder="Display name" onChange={e => change({name: e.target.value})}/> :
          <h1 dir="auto">{draft?.name || player.name}</h1>}
        <div className="profile-links">
          <span>@{username}</span>
          {settings.showTier && hasTier && <a href={'/tier-list/' + username}><ListOrdered size={17}/>Tier list</a>}
          {(['Steam', 'PSN'] as const).map(platform => {
            if (!links[platform]) return null
            const personal = !(platform === 'Steam' ? settings.steam : settings.psn)
            return <a key={platform} href={links[platform]} target="_blank" rel="noreferrer"
              title={personal ? 'Only visible to you. Edit your profile to share this link.' : undefined}>
              <PlatformIcon platform={platform}/>{platform}
              {personal ? <LockKeyhole size={13} aria-label="Only visible to you"/> : <ArrowUpRight size={13}/>}
            </a>
          })}
          {editing && <button className="tool" aria-expanded={panel === 'links'} onClick={() => setPanel(panel === 'links' ? undefined : 'links')}>
            <Link size={15}/>Steam & PSN
          </button>}
        </div>
        {editing ? <input className="edit-headline" aria-label="Headline" value={draft.headline} maxLength={80}
          placeholder="Add a headline" onChange={e => change({headline: e.target.value})}/> :
          settings.headline && <p dir="auto">{settings.headline}</p>}
      </div>
    </header>
    {editing && avatar && <label className="row public-avatar">
      <input type="checkbox" checked={draft.showAvatar} onChange={e => change({showAvatar: e.target.checked})}/>Show avatar publicly
    </label>}
    {editing && panel === 'links' && <Links profiles={profiles} settings={settings} change={change} hasTier={hasTier}/>}
    {editing ? <textarea className="edit-bio" aria-label="About me" value={draft.bio} rows={2}
      placeholder="Write a little about yourself…" maxLength={600} onChange={e => change({bio: e.target.value})}/> :
      settings.bio && <p className="profile-bio" dir="auto">{settings.bio}</p>}
    <div className="profile-columns">
      <div className="profile-main">
        {editing && !settings.showPlaying && <button className="tool add-playing" onClick={() => change({showPlaying: true})}>
          <Plus size={15}/>Show what I’m playing
        </button>}
        {sections.map((section, index) => {
          const picks = section === 'Showcase'
          const items = picks ? showcase : playing
          if (!editing && section !== 'Reviews' && !items.length) return null
          const name = picks ? settings.showcaseTitle || section : section
          return <section key={section} className={section === 'Reviews' ? 'profile-reviews' : ''}>
            <header>
              {editing && picks ? <input className="edit-section" aria-label="Showcase title" value={draft.showcaseTitle}
                maxLength={50} placeholder="Showcase" onChange={e => change({showcaseTitle: e.target.value})}/> : <h2>{name}</h2>}
              {editing && <Order items={sections} label={section} index={index}
                update={items => change({sections: settings.showPlaying ? items : [...items, 'Now playing']})}
                remove={section === 'Now playing' ? () => change({showPlaying: false}) : undefined}/>}
            </header>
            {section === 'Reviews' ? <>
              {!reviews.length && <p className="muted">No public reviews yet.</p>}
              {reviews.slice(0, limit).map((review, index) => <Review key={index} review={review} byline={false}/>)}
              {limit < reviews.length && <button className="link" onClick={() => setLimit(limit + 10)}>More reviews</button>}
            </> : picks && editing ? <ShowcaseEditor games={games} settings={settings} change={change}/> :
              items.length ? <GameRow games={items}/> : <p className="muted">Games you mark as Playing will appear here.</p>}
          </section>
        })}
      </div>
      <Widgets settings={settings} rank={rank} hasTier={hasTier} change={editing ? change : undefined}
        data={draft ? highlights(games, settings.widgets) : player.highlights}/>
    </div>
    {editing && player.published && <button className="tool reset-page" onClick={() => submit(true)} disabled={busy}>Reset public page</button>}
    {draft && <div className="profile-save">
      {error && <p role="alert" className="error">{error}</p>}
      <button className="tool" onClick={() => {
        setPreview(!preview)
        window.scrollTo(0, 0)
      }} disabled={busy}>
        {preview ? <><Pencil size={16}/>Back to edit</> : <><Eye size={16}/>Preview</>}
      </button>
      <button className="tool" disabled={busy} onClick={cancel}>Cancel</button>
      <button className="btn primary" disabled={busy || !draft.name.trim()} onClick={() => submit()}>
        <Check size={16}/>{busy ? 'Saving…' : 'Save'}
      </button>
    </div>}
  </div>
}

export default function Profile({username, refresh, ...props}: Props) {
  const [player, setPlayer] = useState<PlayerProfile>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const url = '/api/public/profiles/' + encodeURIComponent(username)
  useEffect(() => {
    let active = true
    api<PlayerProfile>(url).then(data => { if (active) setPlayer(data) })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [url, retry, props.user?.avatar])
  if (error) return <div className="empty stack">
    <h2>Profile unavailable</h2>
    <p>{error}</p>
    <button className="link" onClick={() => {setError(''); setRetry(retry + 1)}}>Try again</button>
  </div>
  if (!player) return <p className="muted" role="status">Loading profile…</p>
  return <Player {...props} player={player} saved={async () => {
    const [data] = await Promise.all([api<PlayerProfile>(url), refresh()])
    setPlayer(data)
  }}/>
}
