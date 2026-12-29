import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

type Target = {tier: number, before?: string}
type Drag = {id: string, target?: Target}
type Move = (id: string, tier: number, before?: string) => void

const holdMs = 180

function destination(x: number, y: number, id: string): Target | undefined {
  const zone = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-tier]')
  if (!zone) return
  const tier = Number(zone.dataset.tier)
  const slots = zone.querySelector<HTMLElement>('.tier-slots')
  if (!slots) return {tier}
  const rect = slots.getBoundingClientRect()
  // Use layout positions so moving covers don't change the target mid-animation.
  let threshold = slots.querySelector('.tier-target') ? .8 : .5
  for (const tile of slots.querySelectorAll<HTMLElement>('.tier-game')) {
    if (tile.classList.contains('tier-target')) {
      threshold = .2
      continue
    }
    if (tile.dataset.game === id) continue
    const top = rect.top + tile.offsetTop
    const edge = rect.left + tile.offsetLeft + tile.offsetWidth * threshold
    if (y < top - 3 || (y < top + tile.offsetHeight + 3 && x < edge)) {
      return {tier, before: tile.dataset.game}
    }
  }
  return {tier}
}

export function useTierDrag() {
  const [drag, setDrag] = useState<Drag>()
  const ghost = useRef<HTMLDivElement>(null)
  const cancel = useRef<() => void>(undefined)
  const suppressClick = useRef(false)
  useEffect(() => () => cancel.current?.(), [])

  useLayoutEffect(() => {
    const cover = ghost.current
    if (!cover) return
    const slot = document.querySelector<HTMLElement>('.tier-target')
    cover.style.scale = slot ? String(slot.offsetWidth / cover.offsetWidth) : ''
  }, [drag?.target?.tier])

  function begin(event: ReactPointerEvent<HTMLButtonElement>, id: string, move: Move) {
    if (!event.isPrimary || event.button !== 0 || cancel.current) return
    const board = event.currentTarget.closest<HTMLElement>('.tiers')
    if (!board) return
    const {pointerId, clientX, clientY, pointerType} = event
    const bounds = event.currentTarget.getBoundingClientRect()
    const grabX = clientX - bounds.left
    const grabY = clientY - bounds.top
    const touch = pointerType === 'touch'
    const tray = board.querySelector<HTMLElement>('.tier-pool')
    const source = event.currentTarget.closest<HTMLElement>('.tier-rank')
    const nav = document.querySelector<HTMLElement>('.mobile-nav')
    const horizontal = tray?.contains(event.currentTarget) && getComputedStyle(event.currentTarget).touchAction === 'pan-x'
    const expanded = event.currentTarget.closest('.tier-pool[data-expanded=true]')
    const listeners = new AbortController()
    const {signal} = listeners
    const started = performance.now()
    let x = clientX
    let y = clientY
    let frame = 0
    let active = false
    let target: Target | undefined
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()

    function update() {
      const next = destination(x, y, id)
      if (next?.tier === target?.tier && next?.before === target?.before) return
      target = next
      setDrag({id, target})
    }

    function scroll() {
      const pool = tray?.getBoundingClientRect()
      const top = pool && pool.left <= x && pool.right >= x && pool.top <= 1 ? pool.bottom : 0
      const bottom = window.innerHeight - (nav?.clientHeight ?? 0)
      const speed = y >= top && y < top + 32 ? (y - top - 32) / 2
        : y > bottom - 32 ? Math.min(16, (y - bottom + 32) / 2) : 0
      frame = 0
      if (!speed) return
      const before = window.scrollY
      window.scrollBy(0, speed)
      if (before !== window.scrollY) {
        update()
        frame = requestAnimationFrame(scroll)
      }
    }

    function follow(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      x = e.clientX
      y = e.clientY
      if (!active) {
        if (Math.hypot(x - clientX, y - clientY) < (touch ? 8 : 5)) return
        if (touch && performance.now() - started < holdMs) {
          if (horizontal && Math.abs(x - clientX) > Math.abs(y - clientY) * 1.3) return finish()
          if (expanded) return
        }
        active = true
        if (source) source.style.minHeight = source.offsetHeight + 'px'
        if (ghost.current) {
          ghost.current.style.width = bounds.width + 'px'
          ghost.current.style.transformOrigin = `${grabX}px ${grabY}px`
        }
        suppressClick.current = true
        board?.setPointerCapture(pointerId)
        setDrag({id})
      }
      if (ghost.current) {
        ghost.current.style.translate = `${x - grabX}px ${y - grabY}px`
      }
      update()
      if (!frame) frame = requestAnimationFrame(scroll)
    }

    function preventScroll(e: TouchEvent) {
      const held = (expanded || horizontal) && performance.now() - started >= holdMs
      if (e.cancelable && (active || held)) e.preventDefault()
    }
    function finish() {
      cancelAnimationFrame(frame)
      listeners.abort()
      if (source) source.style.minHeight = ''
      if (board?.hasPointerCapture(pointerId)) board.releasePointerCapture(pointerId)
      cancel.current = undefined
      if (active) setDrag(undefined)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') finish()
    }
    function release(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      finish()
      if (active && target) move(id, target.tier, target.before)
    }

    cancel.current = finish
    window.addEventListener('pointermove', follow, {signal})
    window.addEventListener('pointerup', release, {signal})
    window.addEventListener('pointercancel', finish, {signal})
    window.addEventListener('blur', finish, {signal})
    document.addEventListener('keydown', escape, {signal})
    if (touch) document.addEventListener('touchmove', preventScroll, {passive: false, signal})
  }

  return {drag, ghost, begin, suppressClick}
}
