import { Skeleton } from './Skeleton'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import './avatar-crop.css'

type Props = {
  source: Blob
  cancel: () => void
  accept: (image: string) => Promise<void>
}

const size = 320
const centered = { x: 0, y: 0, zoom: 1 }

async function decode(source: Blob) {
  if (source.size > 10 * 1024 * 1024) throw new Error('Choose a photo no larger than 10 MB.')
  const header = String.fromCharCode(...new Uint8Array(await source.slice(0, 12).arrayBuffer()))
  const raster = header.startsWith('\xff\xd8\xff') || header.startsWith('\x89PNG\r\n\x1a\n') ||
    header.startsWith('GIF8') || (header.startsWith('RIFF') && header.slice(8) === 'WEBP') ||
    ['ftypavif', 'ftypavis'].includes(header.slice(4))
  if (!raster || source.type.includes('svg')) {
    throw new Error('Choose a JPEG, PNG, WebP, GIF or AVIF photo.')
  }
  try {
    return await createImageBitmap(source)
  } catch {
    throw new Error('Could not read this photo. Try another image.')
  }
}

function jpeg(canvas: HTMLCanvasElement) {
  for (const quality of [0.92, 0.78]) {
    const url = canvas.toDataURL('image/jpeg', quality)
    if (url.startsWith('data:image/jpeg;base64,') && atob(url.split(',')[1]).length <= 256 * 1024) return url
  }
  throw new Error('Could not resize this photo. Try another image.')
}

export async function profilePhoto(source: Blob) {
  const image = await decode(source)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const side = Math.min(image.width, image.height)
    canvas.getContext('2d')!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size)
    return jpeg(canvas)
  } finally {
    image.close()
  }
}

export default function AvatarCrop({ source, cancel, accept }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number, x: number, y: number } | null>(null)
  const hint = useId()
  const [image, setImage] = useState<ImageBitmap>()
  const [crop, setCrop] = useState(centered)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let disposed = false
    let current: ImageBitmap | undefined
    setImage(undefined)
    setError('')
    setCrop(centered)
    decode(source).then(bitmap => {
      if (disposed) return bitmap.close()
      current = bitmap
      setImage(bitmap)
    }).catch(err => {
      if (!disposed) setError(err instanceof Error ? err.message : 'Could not open this photo.')
    })
    return () => {
      disposed = true
      current?.close()
    }
  }, [source])

  useLayoutEffect(() => {
    if (!image) return
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) {
      setImage(undefined)
      setError('Could not load the photo editor.')
      return
    }
    const side = Math.min(image.width, image.height) / crop.zoom
    const left = (image.width - side) / 2 - crop.x
    const top = (image.height - side) / 2 - crop.y
    ctx.fillStyle = '#17131e'
    ctx.fillRect(0, 0, size, size)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, left, top, side, side, 0, 0, size, size)
  }, [image, crop])

  function adjust(dx: number, dy: number, zoom?: number) {
    if (!image || busy) return
    setCrop(previous => {
      const scale = zoom ?? previous.zoom
      const side = Math.min(image.width, image.height) / scale
      function offset(value: number, delta: number, length: number) {
        const limit = (length - side) / 2
        return Math.max(-limit, Math.min(limit, value + delta * side))
      }
      return {
        zoom: scale,
        x: offset(previous.x, dx, image.width),
        y: offset(previous.y, dy, image.height),
      }
    })
  }

  async function save() {
    if (!image || !canvas.current || busy) return
    setError('')
    setBusy(true)
    try {
      await accept(jpeg(canvas.current))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your photo. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const percent = Math.round(crop.zoom * 100) + '%'
  return (
    <div className="stack avatar-crop" aria-busy={busy}>
      {image ? <>
        <div className="crop-frame" inert={busy}>
          <canvas ref={canvas} width={size} height={size} tabIndex={0} role="group"
            aria-label="Photo position" aria-describedby={hint}
            onKeyDown={event => {
              const step = event.shiftKey ? 0.1 : 0.02
              switch (event.key) {
                case 'ArrowLeft': adjust(-step, 0); break
                case 'ArrowRight': adjust(step, 0); break
                case 'ArrowUp': adjust(0, -step); break
                case 'ArrowDown': adjust(0, step); break
                default: return
              }
              event.preventDefault()
            }}
            onPointerDown={event => {
              if (!event.isPrimary || event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
            }}
            onPointerMove={event => {
              const last = drag.current
              if (!last || last.id !== event.pointerId) return
              const width = event.currentTarget.getBoundingClientRect().width
              adjust((event.clientX - last.x) / width, (event.clientY - last.y) / width)
              last.x = event.clientX
              last.y = event.clientY
            }}
            onLostPointerCapture={() => { drag.current = null }}/>
        </div>
        <p className="muted" id={hint}>Drag the photo or use the arrow keys to move it.</p>
        <div className="row">
          <label className="row">
            Zoom
            <input type="range" min={1} max={4} step={0.01} value={crop.zoom} aria-valuetext={percent}
              disabled={busy} onChange={event => adjust(0, 0, event.target.valueAsNumber)}/>
          </label>
          <span>{percent}</span>
          <button type="button" className="icon-btn" disabled={busy} aria-label="Reset crop" title="Reset crop"
            onClick={() => setCrop(centered)}><RotateCcw size={16}/></button>
        </div>
      </> : !error && <Skeleton view="image"/>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button type="button" className="btn" disabled={busy} onClick={cancel}>Cancel</button>
        <button type="button" className="btn primary push" disabled={busy || !image} onClick={save}>
          {busy ? 'Saving…' : 'Use photo'}
        </button>
      </div>
    </div>
  )
}
