import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { GripHorizontal, MoveDiagonal2 } from 'lucide-react'
import type { ProfileBlock } from '../profile'
import { BlockOptions } from './ProfileBlocks'
import './profile-canvas.css'

type Handle = 'move' | 'resize' | 'left'
type Box = {top: number, height: number}
type Props = {
  blocks: ProfileBlock[]
  update?: (blocks: ProfileBlock[]) => void
  replaceImage: (id: string) => void
  children: (block: ProfileBlock) => ReactNode
}

const gap = 24
const snap = (value: number) => Math.round(value / 12) * 12
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

// Each column remembers its next free pixel. Growing reviews only push down blocks in their path.
function arrange(blocks: ProfileBlock[], heights: Map<string, number>, narrow: boolean) {
  const floor = Array<number>(12).fill(0)
  const boxes = new Map<string, Box>()
  for (const block of blocks) {
    const x = narrow ? 0 : block.x
    const end = narrow ? 12 : x + block.width
    const top = Math.max(...floor.slice(x, end)) + (block.space ?? 0)
    const height = block.height ?? heights.get(block.id) ?? 180
    boxes.set(block.id, {top, height})
    floor.fill(top + height + gap, x, end)
  }
  return boxes
}

export function ProfileCanvas({blocks, update, replaceImage, children}: Props) {
  const canvas = useRef<HTMLDivElement>(null)
  const cancelDrag = useRef<() => void>(undefined)
  useLayoutEffect(() => () => cancelDrag.current?.(), [])
  const [width, setWidth] = useState(0)
  const [heights, setHeights] = useState(new Map<string, number>())
  const [drag, setDrag] = useState<{id: string, blocks: ProfileBlock[]}>()
  const ids = blocks.map(block => block.id).join(',')
  const narrow = width < 700
  const layout = drag?.blocks ?? blocks
  const boxes = arrange(layout, heights, narrow)

  useLayoutEffect(() => {
    const root = canvas.current!
    const measure = () => {
      setWidth(root.clientWidth)
      const next = new Map<string, number>()
      for (const child of root.children) next.set(child.getAttribute('data-block')!, child.clientHeight)
      setHeights(next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    for (const child of root.children) observer.observe(child)
    return () => observer.disconnect()
  }, [ids])

  function patch(block: ProfileBlock, fields: Partial<ProfileBlock>) {
    return blocks.map(item => item === block ? {...item, ...fields} : item)
  }

  function transform(block: ProfileBlock, handle: Handle, dx: number, dy: number) {
    const box = boxes.get(block.id)!
    const columns = narrow ? 0 : Math.round(dx / ((width + gap) / 12))
    const end = block.x + block.width
    if (handle !== 'move') {
      const min = block.kind === 'Image' ? 2 : 4
      const x = handle === 'left' ? clamp(block.x + columns, 0, end - min) : block.x
      const nextWidth = handle === 'left' ? end - x : clamp(block.width + columns, min, 12 - x)
      const height = Math.abs(dy) < 6 ? block.height : clamp(snap(box.height + dy), 84, 1200)
      return patch(block, {x, width: nextWidth, height})
    }

    const x = clamp(block.x + columns, 0, 12 - block.width)
    const top = Math.max(0, box.top + dy)
    const others = blocks.filter(item => item !== block)
    const before = others.findIndex(item => {
      const rect = boxes.get(item.id)!
      return (narrow || (item.x < x + block.width && x < item.x + item.width)) &&
        top < rect.top + Math.min(240, rect.height / 2)
    })
    const index = before < 0 ? others.length : before
    const next = {...block, x, space: 0}
    others.splice(index, 0, next)
    const floor = arrange(others, heights, narrow).get(block.id)!.top
    next.space = clamp(snap(top - floor), 0, 600)
    return others
  }

  function begin(event: PointerEvent<HTMLElement>, block: ProfileBlock, handle: Handle) {
    if (!update || !event.isPrimary || event.button !== 0 || drag) return
    const grip = event.currentTarget
    grip.setPointerCapture(event.pointerId)
    const startY = event.clientY + window.scrollY
    let x = event.clientX
    let y = event.clientY
    let frame = 0
    let next = blocks
    const move = () => {
      const dy = y + window.scrollY - startY
      if (Math.abs(dy) + Math.abs(x - event.clientX) < 5 && next === blocks) return
      next = transform(block, handle, x - event.clientX, dy)
      setDrag({id: block.id, blocks: next})
      const scroll = y < 55 ? -10 : y > window.innerHeight - 85 ? 10 : 0
      if (scroll) {
        window.scrollBy(0, scroll)
        frame = requestAnimationFrame(move)
      }
    }
    const finish = (save: boolean) => {
      cancelAnimationFrame(frame)
      cancelDrag.current = undefined
      grip.onpointermove = grip.onpointerup = grip.onlostpointercapture = null
      document.removeEventListener('keydown', escape)
      setDrag(undefined)
      if (save && next !== blocks) update(next)
    }
    const escape = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') finish(false) }
    document.addEventListener('keydown', escape)
    grip.onpointermove = e => {
      cancelAnimationFrame(frame)
      x = e.clientX
      y = e.clientY
      move()
    }
    grip.onpointerup = () => finish(true)
    cancelDrag.current = () => finish(false)
    grip.onlostpointercapture = cancelDrag.current
  }

  function reorder(block: ProfileBlock, direction: number) {
    const index = blocks.indexOf(block)
    const nextIndex = index + direction
    if (!update || nextIndex < 0 || nextIndex >= blocks.length) return
    const next = [...blocks]
    next.splice(index, 1)
    next.splice(nextIndex, 0, {...block, space: 0})
    update(next)
    requestAnimationFrame(() => canvas.current?.children[nextIndex]?.scrollIntoView({block: 'nearest'}))
  }

  function keyboard(e: KeyboardEvent, block: ProfileBlock, handle: Handle) {
    if (!update || !e.key.startsWith('Arrow')) return
    e.preventDefault()
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
    const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
    if (handle === 'move' && dy) reorder(block, dy)
    else update(transform(block, handle, dx * (width + gap) / 12, dy * 24))
  }

  return <div ref={canvas} className="profile-canvas" data-dragging={!!drag} data-narrow={narrow}>
    {blocks.map(block => {
      const item = layout.find(entry => entry.id === block.id)!
      const box = boxes.get(block.id)!
      const label = block.kind
      const grip = (handle: Handle) => {
        const action = handle === 'move' ? 'Move' : handle === 'resize' ? 'Resize' : 'Resize from left'
        return <button className={'block-grip ' + handle} aria-label={action + ' ' + label}
          title={action + ' (drag or use arrow keys)'} onPointerDown={e => begin(e, block, handle)}
          onKeyDown={e => keyboard(e, block, handle)}>
          {handle === 'move' ? <GripHorizontal size={19}/> : <MoveDiagonal2 size={15}/>}
        </button>
      }
      return <div key={block.id} data-block={block.id} className="profile-block" data-kind={label}
        data-surface={item.surface} data-moving={drag?.id === block.id} data-fixed={!!item.height}
        style={{gridColumn: narrow ? '1 / -1' : (item.x + 1) + ' / span ' + item.width, marginTop: box.top, height: item.height}}>
        {update && <>
          {grip('move')}
          <BlockOptions block={block} change={values => update(patch(block, values))}
            order={narrow ? {
              up: block === blocks[0] ? undefined : () => reorder(block, -1),
              down: block === blocks.at(-1) ? undefined : () => reorder(block, 1),
            } : undefined}
            replaceImage={() => replaceImage(block.id)} remove={() => update(blocks.filter(item => item !== block))}/>
          {!narrow && grip('left')}
          {grip('resize')}
        </>}
        <div className={item.surface === 'glass' || item.surface === 'accent' ? 'block-body game-panel' : 'block-body'} onPointerDown={event => {
          if (block.kind === 'Image' && event.pointerType === 'mouse') begin(event, block, 'move')
        }}>{children(block)}</div>
      </div>
    })}
  </div>
}
