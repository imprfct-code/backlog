import { Skeleton } from './Skeleton'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Camera, Check, ExternalLink, ImageUp, Search } from 'lucide-react'
import type { Game, User } from '../shared'
import { characters } from '../avatars'
import { api } from './api'
import { sources, type ImportSettings, type Source } from './Connections'
import { ArtworkImage, ActiveMark, Cover, Modal, PlatformIcon } from './ui'
import './avatar.css'

const AvatarCrop = lazy(() => import('./AvatarCrop'))

export function Avatar({user}: {user: Pick<User, 'avatar' | 'name'>}) {
  const [missing, setMissing] = useState('')
  return (
    <span className="avatar">
      {user.avatar && user.avatar !== missing
        ? <ArtworkImage src={user.avatar} onError={() => setMissing(user.avatar!)} alt=""/>
        : user.name[0]?.toUpperCase()}
    </span>
  )
}

type Props = {
  user: User
  games: Game[]
  profiles?: ImportSettings['profiles']
} & ({
  onAvatar: (avatar: string | null) => void
  openImport: () => void
  onPick?: never
} | {
  onPick: (choice: AvatarChoice | null) => void
  onAvatar?: never
  openImport?: never
})

export type AvatarChoice = {image: string} | {gameId: string} | {preset: string}

function normalize(value: string) {
  return value.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

function Gallery({user, games, busy, save}: Pick<Props, 'user' | 'games'> & {busy: boolean, save: (choice: AvatarChoice) => void}) {
  const [covers, setCovers] = useState(false)
  const [query, setQuery] = useState('')
  const [preview, setPreview] = useState<string>()
  const search = covers ? 'Find a cover' : 'Find a character or game'
  const options = covers ? games.filter(game => game.cover).map(game => ({
    id: game.id, url: game.cover, name: game.title, game: game.platform,
  })) : characters
  const term = normalize(query)
  const matches = options.filter(item => normalize(item.name + ' ' + item.game).includes(term))
  const current = matches.find(item => item.id === preview) ?? matches.find(item => item.url === user.avatar) ?? matches[0]

  return <>
    <div className="avatar-tools">
      <div className="row">
        <button type="button" aria-pressed={!covers} onClick={() => {setCovers(false); setQuery('')}}>
          {!covers && <ActiveMark group="avatar-source"/>}Characters
        </button>
        {games.some(game => game.cover) && <button type="button" aria-pressed={covers}
          onClick={() => {setCovers(true); setQuery('')}}>
          {covers && <ActiveMark group="avatar-source"/>}My games
        </button>}
      </div>
      <div className="search">
        <Search size={16}/>
        <input type="search" placeholder={search} aria-label={search} value={query}
          onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
          onChange={event => setQuery(event.target.value)}/>
      </div>
    </div>
    <div className="avatar-gallery">
      <div key={search + term} className="avatar-options" role="group" aria-label={covers ? 'Game covers' : 'Characters'}
        onPointerLeave={() => setPreview(undefined)} onBlur={() => setPreview(undefined)}>
        {matches.map(item => (
          <button type="button" key={item.id} title={item.name + (covers ? '' : ' from ' + item.game)}
            aria-label={covers ? 'Use cover of ' + item.name : item.name}
            aria-pressed={item.url === user.avatar} disabled={busy}
            onPointerEnter={() => setPreview(item.id)} onFocus={() => setPreview(item.id)}
            onClick={() => save(covers ? {gameId: item.id} : {preset: item.id})}>
            <span>
              <Cover game={{cover: item.url, title: item.name}}/>
              {item.url === user.avatar && <Check size={16}/>}
            </span>
            <span>{item.name}</span>
          </button>
        ))}
        {!current && <p className="muted">{covers ? 'No matching covers.' : 'No matching characters.'}</p>}
      </div>
      {current && <div className="avatar-preview">
        <span className="avatar-art"><Cover game={{cover: current.url, title: current.name}}/></span>
        <div aria-live="polite"><h3>{current.name}</h3><p className="muted">{current.game}</p></div>
        <span className="avatar-example" aria-hidden="true">
          <Avatar user={{...user, avatar: current.url}}/>{user.name}
        </span>
      </div>}
    </div>
  </>
}

export function AvatarPicker({user, games, profiles, onAvatar, onPick, openImport}: Props) {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState<Blob>()
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const connected = sources.filter(platform => profiles?.[platform])

  function close() {
    setOpen(false)
    setError('')
    setDragging(false)
    setSource(undefined)
  }

  async function save(choice?: AvatarChoice) {
    if (onPick) {
      onPick(choice ?? null)
      close()
      return
    }
    setBusy(true)
    setError('')
    try {
      const {avatar} = await api<{avatar: string | null}>('/api/avatar', choice ? 'PUT' : 'DELETE', choice)
      onAvatar(avatar)
      close()
    } catch (error) {
      setError((error as Error).message)
    } finally { setBusy(false) }
  }

  async function fromProfile(platform: Source) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/import/' + platform + '/avatar')
      if (!response.ok) throw new Error((await response.json()).error)
      const {profilePhoto} = await import('./AvatarCrop')
      await save({image: await profilePhoto(await response.blob())})
    } catch (error) {
      setError((error as Error).message)
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (!open || busy) return
    function paste(event: ClipboardEvent) {
      const image = event.clipboardData?.files[0]
      if (!image?.type.startsWith('image/')) return
      event.preventDefault()
      setError('')
      setSource(image)
    }
    document.addEventListener('paste', paste)
    return () => document.removeEventListener('paste', paste)
  }, [open, busy])

  return (
    <>
      <button type="button" className="avatar-edit" aria-label="Change avatar" onClick={() => setOpen(true)}>
        <Avatar user={user}/><Camera size={17}/>{!onPick && 'Change avatar'}
      </button>
      {open && <Modal labelledBy="avatar-title" close={() => {if (!busy) close()}}>
        <div className="avatar-picker stack" data-dragging={dragging}
          onDragOver={event => {
            if (!event.dataTransfer.types.includes('Files')) return
            event.preventDefault()
            if (!busy) setDragging(true)
          }}
          onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false)
          }}
          onDrop={event => {
            event.preventDefault()
            setDragging(false)
            if (busy) return
            setError('')
            setSource(event.dataTransfer.files[0])
          }}>
          <h2 id="avatar-title">{source ? 'Adjust photo' : 'Choose an avatar'}</h2>
          {source ?
            <Suspense fallback={<Skeleton view="image"/>}>
              <AvatarCrop source={source} cancel={() => {setError(''); setSource(undefined)}}
                accept={image => save({image})}/>
            </Suspense> :
            <>
              <Gallery user={user} games={games} busy={busy} save={save}/>
              <div className="row avatar-actions">
                <input ref={file} hidden type="file" aria-label="Profile image" accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  onChange={event => {
                    setError('')
                    setSource(event.target.files?.[0])
                    event.target.value = ''
                  }}/>
                <button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>
                  <ImageUp size={16}/>Upload photo
                </button>
                {connected.map(platform =>
                  <button type="button" className="btn" disabled={busy} key={platform} aria-label={platform} onClick={() => fromProfile(platform)}>
                    <PlatformIcon platform={platform}/>{platform}
                  </button>)}
                {!connected.length && profiles && openImport && <button type="button" className="link" disabled={busy} onClick={openImport}>Connect a profile</button>}
                {user.avatar && <button type="button" className="link" disabled={busy} onClick={() => save()}>Remove</button>}
              </div>
              <p className="muted avatar-help">Drop or paste an image to crop it.
                <a href="https://steamcommunity.com/actions/GameAvatars/" target="_blank" rel="noreferrer">
                  Browse Steam avatars <ExternalLink size={13}/>
                </a>
              </p>
            </>}
          {error && <p role="alert" className="error">{error}</p>}
        </div>
      </Modal>}
    </>
  )
}
