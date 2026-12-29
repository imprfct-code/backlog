import { useEffect, useEffectEvent, useState } from 'react'
import { ArrowRight, Undo2 } from 'lucide-react'
import type { TierRow } from '../shared'
import type { TierGame } from '../tiers'
import { StoreCover } from './GameInfo'
import { Modal } from './ui'

type Choice = 'keep' | 'move' | 'skip'

function compare(count: number, choices: Choice[]) {
  const order = Array.from({length: count}, (_, index) => index)
  let step = 0
  // Merge neighboring groups. A single pick settles two groups already in order.
  for (let size = 1; size < count; size *= 2) {
    for (let middle = size; middle < count; middle += 2 * size) {
      let low = middle - size
      for (let next = middle; next < Math.min(count, middle + size); next++) {
        let high = next
        while (low < high) {
          const probe = high === middle && next === middle ? middle - 1 : Math.floor((low + high) / 2)
          const choice = choices[step++]
          if (!choice) return {order, pair: [order[probe], order[high]]}
          if (choice === 'move') {
            const [winner] = order.splice(high, 1)
            order.splice(probe, 0, winner)
            high = probe
          } else low = probe + 1
        }
        if (high === next) break
        low = high + 1
      }
    }
  }
  return {order, pair: []}
}

type Props = {
  rows: TierRow[]
  library: Map<string, TierGame>
  apply: (order: string[]) => void
  close: () => void
}

export function TierDuels({rows, library, apply, close}: Props) {
  const [choices, setChoices] = useState<Choice[]>([])
  const [review, setReview] = useState(false)
  const slots = rows.flatMap(row => row.ids.map(id => ({id, label: row.label})))
  const {order, pair} = compare(slots.length, choices)
  const playing = !!pair.length && !review
  const skipped = choices.filter(answer => answer === 'skip').length
  const picks = choices.length - skipped
  const changed = order.some((before, after) => before !== after)
  const cards = choices.length % 2 ? pair.toReversed() : pair

  function choose(index: number) {
    setChoices([...choices, index === pair[0] ? 'keep' : 'move'])
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!playing || event.repeat || event.altKey || event.metaKey || event.ctrlKey) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    choose(cards[event.key === 'ArrowLeft' ? 0 : 1])
  })

  useEffect(() => {
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  function undo() {
    setChoices(choices.slice(0, -1))
  }

  function dismiss() {
    if (!changed || window.confirm('Discard the new order? Your tier list will stay as it was.')) close()
  }

  return <Modal close={dismiss}>
    <div className="stack tier-duels">
      <header>
        <h2 id="dialog-title">{playing ? 'Pick a winner' : changed ? 'Review changes' : 'No changes'}</h2>
        <p className="muted meta" role="status">
          <span>{slots.length} games</span>
          {picks > 0 && <span>{picks} {picks === 1 ? 'pick' : 'picks'}</span>}
          {skipped > 0 && <span>{skipped} skipped</span>}
        </p>
      </header>
      {playing ? <>
        <div className="tier-duel-cards" aria-live="polite">
          <span aria-hidden="true">VS</span>
          {cards.map((index, side) => {
            const game = library.get(slots[index].id)!
            return <button key={game.id} onClick={() => choose(index)}
              aria-keyshortcuts={side ? 'ArrowRight' : 'ArrowLeft'}>
              <span className="poster" aria-hidden="true"><StoreCover game={game}/></span>
              <span><kbd aria-hidden="true">{side ? '→' : '←'}</kbd><bdi>{game.title}</bdi></span>
            </button>
          })}
        </div>
        <div className="row">
          <button className="tier-action" onClick={undo} disabled={!choices.length}><Undo2 size={15}/>Undo</button>
          <button className="tier-action" title="Keep the current order" onClick={() => setChoices([...choices, 'skip'])}>Skip</button>
          <button className="btn push" onClick={() => setReview(true)} disabled={!changed}>Review</button>
        </div>
      </> : <>
        {changed ? <>
          <p className="muted">Moved games by overall rank. Each tier keeps its size.</p>
          <div className="tier-duel-changes">
            {order.map((before, after) => before !== after && <div key={before} className="row">
              <bdi>{library.get(slots[before].id)!.title}</bdi>
              <span>{slots[before].label} #{before + 1}</span><ArrowRight size={14}/>
              <strong>{slots[after].label} #{after + 1}</strong>
            </div>)}
          </div>
        </> : <p className="muted">Your games are already in this order.</p>}
        <div className="row">
          {review ? <button className="btn" onClick={() => setReview(false)}>Keep comparing</button> :
            <button className="tier-action" onClick={undo}><Undo2 size={15}/>Undo</button>}
          {changed ? <button className="btn primary push" onClick={() => apply(order.map(i => slots[i].id))}>Apply order</button> :
            <button className="btn primary push" onClick={close}>Done</button>}
        </div>
      </>}
    </div>
  </Modal>
}
