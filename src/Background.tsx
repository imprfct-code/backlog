import { Skeleton } from './Skeleton'
import { useEffect, useRef, useState } from 'react'
import { Popover } from '@base-ui/react/popover'
import { Check, Upload, X } from 'lucide-react'
import { api } from './api'
import { PixelIcon } from './PixelIcon'
import { gameScenes, landscapes, scenes } from '../profile'
import './background.css'

const guestKey = 'backlog.guest.background'
const jpeg = 'data:image/jpeg;base64,'
const endpoint = '/api/background'
type BackgroundResponse = { background: string | null }
type Choice = typeof scenes[number] | File
type Failure = { message: string, retry?: Choice | 'load' }

async function loadBackground(userId: string | undefined) {
  if (!userId) return localStorage.getItem(guestKey)
  return (await api<BackgroundResponse>(endpoint)).background
}

function imageUrl(value: string | null, guest: boolean) {
  if (!value) return scenes[0].url
  const scene = scenes.find(item => item.id === value)
  if (scene) return scene.url
  if (!guest && /^\/api\/background\/[a-f0-9-]+$/i.test(value)) return value
  if (guest && value.startsWith(jpeg)) {
    const binary = atob(value.slice(jpeg.length))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
    return URL.createObjectURL(new Blob([bytes], {type: 'image/jpeg'}))
  }
  throw new Error('Invalid background')
}

export async function compress(file: File) {
  if (!/^image\/(jpeg|png|webp|avif|gif)$/.test(file.type)) {
    throw new Error('Choose a JPEG, PNG, WebP, AVIF or GIF image')
  }
  const image = await createImageBitmap(file).catch(() => { throw new Error('Could not open this image') })
  try {
    const scale = Math.min(1, 2560 / image.width, 1440 / image.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const ctx = canvas.getContext('2d', {alpha: false})
    if (!ctx) throw new Error('Could not prepare this image')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const maxLength = jpeg.length + 4 * Math.floor(2 * 1024 * 1024 / 3)
    for (const quality of [0.9, 0.75, 0.6, 0.45]) {
      const data = canvas.toDataURL('image/jpeg', quality)
      if (data.startsWith(jpeg) && data.length <= maxLength) return data
    }
    throw new Error('Choose a smaller image')
  } finally {
    image.close()
  }
}

export function useBackground(userId: string | undefined) {
  const [saved, setSaved] = useState<{owner?: string, url: string}>()
  const [preview, setPreview] = useState<string>()
  const [saving, setSaving] = useState<string>()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<Failure>()
  const [attempt, setAttempt] = useState(0)
  const upload = useRef<HTMLInputElement>(null)
  const version = useRef(0)
  const selected = saved?.owner === userId ? saved?.url : undefined
  const custom = selected !== undefined && !scenes.some(scene => scene.url === selected)
  const busy = saving !== undefined || (selected === undefined && !error)

  useEffect(() => setOpen(false), [userId])

  useEffect(() => {
    const session = ++version.current
    setSaving(undefined)
    setPreview(undefined)
    setSaved(undefined)
    setError(undefined)
    async function load() {
      try {
        const value = await loadBackground(userId)
        if (session === version.current) setSaved({owner: userId, url: imageUrl(value, !userId)})
      } catch {
        if (session === version.current) setError({message: 'Could not load your background', retry: 'load'})
      }
    }
    void load()
    return () => { version.current++ }
  }, [userId, attempt])

  useEffect(() => () => {
    if (saved?.url.startsWith('blob:')) URL.revokeObjectURL(saved.url)
  }, [saved])

  async function choose(choice: Choice) {
    if (busy) return
    const session = version.current
    setSaving(choice instanceof File ? selected ?? scenes[0].url : choice.url)
    setPreview(undefined)
    setError(undefined)
    let ready = false
    try {
      let value = choice instanceof File ? await compress(choice) : choice.id === 'dusk' ? null : choice.id
      if (session !== version.current) return
      ready = true
      if (userId) {
        const body = choice instanceof File ? {image: value} : {preset: value}
        const result = value
          ? await api<BackgroundResponse>(endpoint, 'PUT', body)
          : await api<BackgroundResponse>(endpoint, 'DELETE')
        value = result.background
      } else if (value) {
        localStorage.setItem(guestKey, value)
      } else {
        localStorage.removeItem(guestKey)
      }
      if (session !== version.current) return
      setSaved({owner: userId, url: imageUrl(value, !userId)})
      setOpen(false)
    } catch (err) {
      if (session !== version.current) return
      if (ready) {
        const message = userId ? 'Could not save your background' : 'Could not save this background on your device'
        setError({message, retry: choice})
      } else {
        setError({message: err instanceof Error ? err.message : 'Choose another image'})
      }
    } finally {
      if (session === version.current) setSaving(undefined)
    }
  }

  function renderScene(scene: typeof scenes[number]) {
    return <button type="button" key={scene.id} disabled={busy} aria-pressed={selected === scene.url}
      onPointerEnter={event => { if (event.pointerType !== 'touch') setPreview(scene.url) }}
      onPointerLeave={() => setPreview(undefined)}
      onFocus={() => setPreview(scene.url)} onBlur={() => setPreview(undefined)}
      onClick={() => choose(scene)}>
      {scene.url && <img src={'/backgrounds/thumbs/' + scene.id + '.webp'} alt=""/>}
      <span>{scene.name}</span>
      {selected === scene.url && <Check size={15}/>}
    </button>
  }

  const control = (
    <Popover.Root open={open} onOpenChange={next => { setOpen(next); setPreview(undefined) }}>
      <Popover.Trigger className="background-trigger" aria-label="Change background" title="Change background">
        <PixelIcon name="landscape" size={18}/>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="background-position" align="end" sideOffset={8} collisionPadding={10}>
          <Popover.Popup className="background-panel" aria-busy={busy}>
            <div className="row">
              <Popover.Title>Background</Popover.Title>
              <Popover.Close className="icon-btn push" aria-label="Close"><X size={17}/></Popover.Close>
            </div>
            <div className="background-choices">
              {landscapes.map(renderScene)}
              <button type="button" className="upload-background" disabled={busy}
                onClick={() => upload.current?.click()}>
                {custom && <img src={selected} alt=""/>}
                <span><Upload size={15}/>{custom ? 'Replace image' : 'Upload image'}</span>
                {custom && <Check size={15}/>}
              </button>
            </div>
            <h3 id="game-scenes">Games</h3>
            <div className="background-choices" role="group" aria-labelledby="game-scenes">
              {gameScenes.map(renderScene)}
            </div>
            <input type="file" ref={upload} hidden accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
              onChange={event => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void choose(file)
              }}/>
            {busy && (saving !== undefined ? <p role="status" className="muted">Applying…</p> : <Skeleton view="lines"/>)}
            {error && <p role="alert" className="error">{error.message}{' '}
              {error.retry && <button type="button" className="link" onClick={() => {
                if (error.retry === 'load') setAttempt(attempt + 1)
                else if (error.retry) void choose(error.retry)
              }}>Retry</button>}
            </p>}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )

  const url = selected === undefined ? scenes[0].url : saving ?? (open ? preview : undefined) ?? selected
  useEffect(() => {
    const root = document.documentElement.style
    root.setProperty('--scene-bg', url ? 'url("' + url + '")' : 'none')
    return () => { root.removeProperty('--scene-bg') }
  }, [url])
  return {url, control}
}
