import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowUpRight, Check, Copy, Eye, ImageIcon, Link, LockKeyhole, Settings, Undo2,
} from 'lucide-react'
import {
  blockLimit, externalLink, highlights, profileBlocks, profileWidgets, scenes, steamLink, psnLink,
  type BlockKind, type PlayerProfile, type ProfileBlock, type ProfileGame, type ProfileSettings, type Widget,
} from '../profile'
import type { Game, User } from '../shared'
import { tierKey } from '../tiers'
import { api } from './api'
import { ActionMenu } from './ActionMenu'
import { Avatar, AvatarPicker, type AvatarChoice } from './Avatar'
import { PixelIcon } from './PixelIcon'
import { useProfileMedia } from './useProfileMedia'
import { ProfileCanvas } from './ProfileCanvas'
import { AddBlock, CustomBlock } from './ProfileBlocks'
import { Skeleton } from './Skeleton'
import type { ImportSettings } from './Connections'
import { Review } from './Feed'
import { GameLink } from './GameInfo'
import { useRecommendations } from './Recommendations'
import { SceneDetails } from './SceneDetails'
import { Artwork, Links, ShowcaseEditor } from './ProfileTools'
import { Cover, MoreButton, PlatformIcon, tiltCover } from './ui'
import './profile.css'

type Props = {
  username: string
  games: Game[]
  user?: User | null
  account: () => void
  refresh: () => Promise<void>
}

function GameRow({games}: {games: ProfileGame[]}) {
  return <div className="showcase">
    {games.map((game, index) => <GameLink key={index} game={game}>
      <span className="poster" onPointerMove={tiltCover}><Cover game={game}/></span>
      <span className="showcase-caption"><bdi>{game.title}</bdi><span className="platform"><PlatformIcon platform={game.platform}/></span></span>
    </GameLink>)}
  </div>
}

type PublicTier = NonNullable<PlayerProfile['rank']>
const minimumShared = 5

function compareRankings(ranked: string[], rows: PublicTier[]) {
  const position = new Map(ranked.map((title, index) => [tierKey(title), index + 1]))
  const counts = new Uint32Array(ranked.length + 1)
  let shared = 0
  let agreed = 0
  // A Fenwick tree counts earlier games ranked higher by the viewer without listing every pair.
  for (const row of rows) {
    for (const game of row.games) {
      const rank = position.get(tierKey(game.title))
      if (!rank) continue
      shared++
      for (let i = rank - 1; i > 0; i -= i & -i) agreed += counts[i]
      for (let i = rank; i < counts.length; i += i & -i) counts[i]++
    }
  }
  return {shared, agreed, pairs: shared * (shared - 1) / 2}
}

function TasteComparison({username}: {username: string}) {
  const {ranked, known} = useRecommendations()
  const [rows, setRows] = useState<PublicTier[]>()
  const enough = ranked.length >= minimumShared
  useEffect(() => {
    if (!enough) return
    let active = true
    api<{rows: PublicTier[]}>('/api/public/tiers/' + encodeURIComponent(username))
      .then(data => { if (active) setRows(data.rows) })
      .catch(() => {})
    return () => { active = false }
  }, [username, enough])

  const comparison = useMemo(() => rows && compareRankings(ranked, rows), [ranked, rows])
  if (!rows || !comparison || comparison.shared < minimumShared) return null
  const {shared, agreed, pairs} = comparison
  const top = rows.find(row => row.games.length)
  const pick = agreed / pairs >= 2 / 3 && top?.games.find(game => !known(game))
  return <div className="profile-comparison">
    <div className="shared-ranks">
      <strong>{shared} games in common</strong>
      <div aria-hidden="true"><span style={{width: agreed / pairs * 100 + '%'}}/></div>
    </div>
    <div>
      <p>You ranked {agreed.toLocaleString('en')} of {pairs.toLocaleString('en')} pairs in the same order.</p>
      {pick && <p>Try <GameLink game={pick} className="link"><bdi>{pick.title}</bdi></GameLink> from their top tier.</p>}
    </div>
  </div>
}

const widgetIcons = {'Top tier': 'tiers', 'Most played': 'chart', 'Trophy case': 'star', Favorites: 'heart'} as const

function WidgetContent({kind, data, rank}: {kind: Widget, data: PlayerProfile['highlights'], rank?: PlayerProfile['rank']}) {
  const items = data[kind]
  return <section className="player-widget">
    <header><h2><PixelIcon name={widgetIcons[kind]} size={18}/>{kind}</h2></header>
    {kind === 'Top tier' && rank ? <div className="top-tier" data-long={rank.label.length > 2}>
      <strong>{rank.label}</strong>
      <div>{rank.games.slice(0, 4).map((game, i) =>
        <GameLink game={game} key={i} className="poster"><Cover game={game}/></GameLink>)}</div>
    </div> : items?.length ? kind === 'Favorites' ? <GameRow games={items}/> :
      items.map((game, i) => <GameLink key={i} game={game} className="widget-game">
        <span className="mini"><Cover game={game}/></span>
        <span><bdi>{game.title}</bdi><small>{game.platform}</small></span>
        <strong>{game.value}</strong>
      </GameLink>) : <p className="muted">Hidden while empty</p>}
  </section>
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

type Draft = ProfileSettings & {name: string, avatarChoice?: AvatarChoice | null, blocks: ProfileBlock[]}

function Player({player, games, user, account, saved}: Omit<Props, 'username' | 'refresh'> & {
  player: PlayerProfile, saved: () => Promise<void>
}) {
  const {username, reviews, hasTier, rank} = player
  const [draft, setDraft] = useState<Draft>()
  const media = useProfileMedia(username)
  const fileInput = useRef<HTMLInputElement>(null)
  const replacing = useRef<string>(undefined)
  const history = useRef<Draft[]>([])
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
  const custom = media.src(settings.wallpaper) ?? player.bannerUrl
  const scene = scenes.find(scene => scene.id === settings.banner)
  const background = settings.banner === 'custom' ? custom : scene?.url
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
  const blocks = draft?.blocks ?? profileBlocks(settings, hasTier)
  const data = draft ? highlights(games, profileWidgets.filter(kind => blocks.some(item => item.kind === kind))) : player.highlights
  const visible = blocks.filter(({kind, text}) => {
    if (kind === 'Top tier' && !hasTier) return false
    if (editing || kind === 'Reviews' || kind === 'Profile' || kind === 'Image' || kind === 'Link') return true
    if (kind === 'Text') return !!text?.trim()
    if (kind === 'Showcase') return showcase.length > 0
    if (kind === 'Now playing') return playing.length > 0
    return kind === 'Top tier' ? !!rank : !!data[kind]?.length
  })

  useEffect(() => {
    if (!owner) return
    api<ImportSettings>('/api/import').then(data => setProfiles(data.profiles)).catch(() => {})
  }, [owner])

  function change(update: Partial<Draft>) {
    if (!draft) return
    history.current = [...history.current.slice(-39), draft]
    setDraft({...draft, ...update})
    setError('')
  }

  function undo() {
    const previous = history.current.pop()
    if (previous) setDraft(previous)
    setError('')
  }

  function cancel() {
    history.current = []
    media.clear()
    setDraft(undefined)
    setPanel(undefined)
    setError('')
    setPreview(false)
  }

  function pickImage(id?: string) {
    replacing.current = id
    fileInput.current?.click()
  }

  function add(kind: BlockKind, images?: {url: string, ratio: number}[]) {
    if (kind === 'Image' && !images) return pickImage()
    const widget = profileWidgets.some(name => name === kind)
    const custom = kind === 'Image' || kind === 'Link' || kind === 'Text'
    const additions = (images ?? [undefined]).map((image, index): ProfileBlock => ({
      id: custom ? crypto.randomUUID() : kind,
      kind, x: image && index % 2 ? 6 : 0, width: widget ? 4 : custom ? 6 : 8,
      surface: widget || kind === 'Link' ? 'glass' : 'clear',
      media: image?.url,
      height: image ? Math.round(Math.max(150, Math.min(600, 510 / image.ratio))) : undefined,
    }))
    const next = [...blocks]
    next.splice(blocks.findIndex(block => block.kind === 'Profile') + 1, 0, ...additions)
    change({blocks: next})
    requestAnimationFrame(() => {
      const added = document.querySelector<HTMLElement>('[data-block="' + additions[0].id + '"]')
      if (added?.contains(document.activeElement)) return
      added?.scrollIntoView({block: 'center'})
      added?.querySelector<HTMLElement>('textarea, input')?.focus({preventScroll: true})
    })
  }

  async function upload(files: File[], target?: string) {
    if (!files.length || busy) return
    if (!target && files.length + blocks.length > blockLimit) return setError('You can add up to ' + blockLimit + ' blocks.')
    setBusy(true)
    try {
      const images: {url: string, ratio: number}[] = []
      for (const file of files) images.push(await media.prepare(file))
      if (target === 'background') change({wallpaper: images[0].url, banner: 'custom'})
      else if (target) change({blocks: blocks.map(item => item.id === target ? {...item, media: images[0].url} : item)})
      else add('Image', images)
    } catch (err) {
      setError((err as Error).message)
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (!editing) return
    function paste(event: ClipboardEvent) {
      if (document.querySelector('dialog[open]')) return
      const files = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith('image/'))
      if (files.length) {
        event.preventDefault()
        void upload(files)
      }
    }
    function shortcut(event: KeyboardEvent) {
      if (busy || !event.metaKey && !event.ctrlKey || event.key.toLowerCase() !== 'z' || event.shiftKey) return
      if (document.querySelector('dialog[open], input:focus, textarea:focus, [data-dragging=true]')) return
      event.preventDefault()
      undo()
    }
    document.addEventListener('paste', paste)
    document.addEventListener('keydown', shortcut)
    return () => {
      document.removeEventListener('paste', paste)
      document.removeEventListener('keydown', shortcut)
    }
  })

  async function submit(reset = false) {
    if (!draft || busy) return
    if (reset && !window.confirm('Remove your profile artwork, links and showcase? Your account, public reviews and tier list will stay.')) return
    const invalidBlock = blocks.find(item => (item.kind === 'Link' || item.url) && !externalLink(item.url ?? ''))
    if (!reset && invalidBlock) {
      setPreview(false)
      setError(invalidBlock.kind === 'Link' ? 'Enter a valid link address.' : 'Check the link in Image options.')
      requestAnimationFrame(() => {
        const element = document.querySelector<HTMLElement>('[data-block="' + invalidBlock.id + '"]')
        element?.scrollIntoView({block: 'center'})
        element?.querySelector<HTMLElement>(invalidBlock.kind === 'Link' ? 'input' : '.block-options')?.focus()
      })
      return
    }
    if (!reset && invalid) {
      setPanel('links')
      setPreview(false)
      setError(invalid)
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.link-fields input[aria-invalid=true]')?.focus())
      return
    }
    setBusy(true)
    setError('')
    try {
      if (reset) await api('/api/profile', 'DELETE')
      else {
        const payload = {...draft, wallpaper: draft.banner === 'custom' ? draft.wallpaper : undefined}
        await api('/api/profile', 'PUT', {...payload, ...await media.upload(payload)})
      }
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

  return <div className="profile-page" data-editing={editing} aria-busy={busy} style={{'--accent': settings.accent} as CSSProperties}
    onDragOver={event => { if (editing && event.dataTransfer.types.includes('Files')) event.preventDefault() }}
    onDrop={event => {
      if (!editing || !event.dataTransfer.files.length) return
      event.preventDefault()
      void upload([...event.dataTransfer.files])
    }}>
    {createPortal(<div className="profile-scene" aria-hidden="true">
      {background && <img src={background} alt="" style={{objectPosition: settings.position + '% ' + settings.position + '%'}}/>}
      {scene && 'focus' in scene && <SceneDetails key={scene.id} scene={scene.id} position={settings.position}/>}
    </div>, document.body)}
    <div className="profile-toolbar" role="group" aria-label="Profile actions">
      {editing ? <>
        <span className="layout-hint">Drag the handle to move a block. Drag a corner to resize.</span>
        <button className="btn" aria-expanded={panel === 'art'} onClick={() => setPanel(panel === 'art' ? undefined : 'art')}>
          <ImageIcon size={16}/>Background & color
        </button>
        <button className="btn" aria-expanded={panel === 'links'} onClick={() => setPanel(panel === 'links' ? undefined : 'links')}>
          <Link size={15}/>Links
        </button>
      </> : <>
        <span className="profile-label" role="status"><PixelIcon name="user" size={21}/>
          {preview ? 'Profile preview' : copied ? 'Link copied' : 'Player profile'}
        </span>
        {!preview && owner && <>
          <button className="btn" onClick={() => setDraft({...player.settings, name: player.name, blocks})}><PixelIcon name="pencil"/>Edit profile</button>
          <ActionMenu label="More profile actions" items={[
            player.published && {label: 'Copy profile link', icon: <Copy size={16}/>, onClick: share},
            {label: 'Account settings', icon: <Settings size={16}/>, onClick: account},
          ]}/>
        </>}
        {!owner && player.published && <button className="btn" onClick={share}><Copy size={15}/>Share</button>}
      </>}
    </div>
    {editing && panel === 'art' && <Artwork settings={settings} change={change} upload={file => upload([file], 'background')} custom={custom}/>}
    {editing && panel === 'links' && <Links profiles={profiles} settings={settings} change={change} hasTier={hasTier}/>}
    {editing && <input type="file" hidden multiple ref={fileInput} aria-label="Upload images or GIFs"
      accept="image/gif,image/png,image/jpeg,image/webp,image/avif" onChange={e => {
        const files = [...(e.target.files ?? [])]
        void upload(replacing.current ? files.slice(0, 1) : files, replacing.current)
        e.target.value = ''
      }}/>}
    <ProfileCanvas blocks={visible} replaceImage={pickImage} update={editing ? blocks => change({blocks}) : undefined}>
      {block => {
        const {kind} = block
        if (kind === 'Profile') return <>
          <header className="profile-identity">
            <div className="profile-portrait">
              {editing && user ? <AvatarPicker user={{...user, avatar}} games={games} profiles={profiles}
                onPick={avatarChoice => change({avatarChoice, showAvatar: !!avatarChoice})}/> :
                <Avatar user={{name: draft?.name || player.name, avatar: displayAvatar}}/>}
            </div>
            <div className="identity">
              <span className="profile-handle">@{username}</span>
              {editing ? <input className="edit-name" aria-label="Display name" value={draft.name} maxLength={50}
                placeholder="Display name" onChange={e => change({name: e.target.value})}/> :
                <h1 dir="auto">{draft?.name || player.name}</h1>}
              {editing ? <input className="edit-headline" aria-label="Headline" value={draft.headline} maxLength={80}
                placeholder="Add a headline" onChange={e => change({headline: e.target.value})}/> :
                settings.headline && <p dir="auto">{settings.headline}</p>}
              {!editing && (settings.showTier && hasTier || links.Steam || links.PSN) && <nav className="profile-links" aria-label="Player links">
                {settings.showTier && hasTier && <a href={'/tier-list/' + username}><PixelIcon name="tiers"/>Tier list</a>}
                {(['Steam', 'PSN'] as const).map(platform => {
                  if (!links[platform]) return null
                  const personal = !(platform === 'Steam' ? settings.steam : settings.psn)
                  return <a key={platform} href={links[platform]} target="_blank" rel="noreferrer"
                    title={personal ? 'Only visible to you. Edit your profile to share this link.' : undefined}>
                    <PlatformIcon platform={platform}/>{platform}
                    {personal ? <LockKeyhole size={13} aria-label="Only visible to you"/> : <ArrowUpRight size={13}/>}
                  </a>
                })}
              </nav>}
            </div>
          </header>
          {editing && avatar && <label className="row public-avatar">
            <input type="checkbox" checked={draft.showAvatar} onChange={e => change({showAvatar: e.target.checked})}/>Show avatar publicly
          </label>}
          {editing ? <textarea className="edit-bio" aria-label="About me" value={draft.bio} rows={2}
            placeholder="Write a little about yourself…" maxLength={600} onChange={e => change({bio: e.target.value})}/> :
            settings.bio && <p className="profile-bio" dir="auto">{settings.bio}</p>}
          {!owner && settings.showTier && hasTier && <TasteComparison username={username}/>}
        </>
        if (kind === 'Reviews') return <section className="profile-reviews">
          <header><h2>Reviews</h2>{reviews.length > 0 && <span>{reviews.length}</span>}</header>
          {!reviews.length && <p className="muted">No public reviews yet.</p>}
          {reviews.slice(0, limit).map(review => <Review key={review.id} review={review} byline={false}/>)}
          {limit < reviews.length && <MoreButton items="reviews" onClick={() => setLimit(limit + 10)}/>}
        </section>
        if (kind === 'Showcase' || kind === 'Now playing') {
          const picks = kind === 'Showcase'
          const items = picks ? showcase : playing
          return <section>
            <header>
              {editing && picks ? <input className="edit-section" aria-label="Showcase title" value={draft.showcaseTitle}
                maxLength={50} placeholder="Showcase" onChange={e => change({showcaseTitle: e.target.value})}/> :
                <h2 className={picks && settings.showcaseTitle ? 'custom-title' : undefined}>{picks ? settings.showcaseTitle || kind : kind}</h2>}
              {items.length > 0 && <span>{items.length}</span>}
            </header>
            {picks && editing ? <ShowcaseEditor games={games} settings={settings} change={change}/> :
              items.length ? <GameRow games={items}/> : <p className="muted">No games in progress</p>}
          </section>
        }
        if (kind === 'Text' || kind === 'Image' || kind === 'Link') {
          return <CustomBlock block={block} src={media.src(block.media)} change={editing ? fields =>
            change({blocks: blocks.map(item => item === block ? {...item, ...fields} : item)}) : undefined}/>
        }
        return <WidgetContent kind={kind} rank={rank} data={data}/>
      }}
    </ProfileCanvas>
    {editing && player.published && <button className="tool reset-page" onClick={() => submit(true)} disabled={busy}>Reset public page</button>}
    {draft && <div className="profile-save game-panel" role="group" aria-label="Profile changes">
      {error && <p role="alert" className="error">{error}</p>}
      {editing && !busy && <>
        <AddBlock hasTier={hasTier} blocks={blocks} add={add}/>
        <button className="icon-btn" aria-label="Undo" title="Undo" disabled={busy || !history.current.length}
          onClick={undo}><Undo2 size={17}/></button>
      </>}
      <button className="tool" aria-label={preview ? "Back to edit" : "Preview"} onClick={() => {
        setPreview(!preview)
        window.scrollTo(0, 0)
      }} disabled={busy}>
        {preview ? <><PixelIcon name="pencil"/>Back to edit</> : <><Eye size={16}/><span>Preview</span></>}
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
  if (!player) return <Skeleton view="Profile"/>
  return <Player {...props} player={player} saved={async () => {
    const [data] = await Promise.all([api<PlayerProfile>(url), refresh()])
    setPlayer(data)
  }}/>
}
