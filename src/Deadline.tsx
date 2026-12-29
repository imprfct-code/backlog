import { useContext, useRef, useState, type KeyboardEvent } from 'react'
import { Popover } from '@base-ui/react/popover'
import { CalendarDays } from 'lucide-react'
import { PixelIcon } from './PixelIcon'
import { localDate } from './plan'
import { DialogContainer } from './ui'
import './deadline.css'

const display = new Intl.DateTimeFormat('en', {dateStyle: 'medium'})
const monthLabel = new Intl.DateTimeFormat('en', {month: 'long', year: 'numeric'})
const dayLabel = new Intl.DateTimeFormat('en', {dateStyle: 'full'})
const weekdays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

function shiftMonth(date: Date, months: number) {
  const year = date.getFullYear()
  const month = date.getMonth() + months
  const last = new Date(year, month + 1, 0).getDate()
  return new Date(year, month, Math.min(date.getDate(), last))
}

export function Deadline({value, onChange}: {value: string, onChange: (value: string) => void}) {
  const dialog = useContext(DialogContainer)
  const [cursor, setCursor] = useState('')
  const active = useRef<HTMLButtonElement>(null)
  const now = new Date()
  const today = localDate(now)
  const selected = value < today ? today : value
  const deadline = new Date(selected + 'T12:00')
  const date = cursor ? new Date(cursor + 'T12:00') : deadline
  const year = date.getFullYear()
  const month = date.getMonth()
  const first = new Date(year, month, 1)
  const count = new Date(year, month + 1, 0).getDate()
  const nextWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7)

  function choose(day: Date) {
    const next = localDate(day)
    if (next < localDate()) return
    onChange(next)
    setCursor('')
  }

  function move(day: Date) {
    const next = localDate(day)
    setCursor(next < today ? today : next)
  }

  function navigate(event: KeyboardEvent) {
    const weekday = (date.getDay() + 6) % 7
    const offsets: Record<string, number> = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday,
    }
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      move(shiftMonth(date, (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1)))
    } else if (event.key in offsets) {
      move(new Date(year, month, date.getDate() + offsets[event.key]))
    } else return
    event.preventDefault()
    requestAnimationFrame(() => active.current?.focus())
  }

  return (
    <Popover.Root open={!!cursor} onOpenChange={open => setCursor(open ? selected : '')}>
      <Popover.Trigger className="dropdown deadline-trigger" aria-label="Finish by" aria-description={dayLabel.format(deadline)}>
        <CalendarDays size={16}/>{display.format(deadline)}
        <PixelIcon className="dropdown-arrow" name="down"/>
      </Popover.Trigger>
      <Popover.Portal container={dialog}>
        <Popover.Positioner className="deadline-position" positionMethod="fixed" sideOffset={6} sticky
          collisionPadding={10} collisionAvoidance={{side: 'shift', align: 'shift'}}>
          <Popover.Popup className="deadline-calendar" aria-label="Choose a finish date" initialFocus={active}>
            <div className="deadline-month">
              <button type="button" aria-label="Previous month" disabled={first <= now} onClick={() => move(shiftMonth(date, -1))}>
                <PixelIcon name="cursor" size={20}/>
              </button>
              <strong aria-live="polite">{monthLabel.format(date)}</strong>
              <button type="button" aria-label="Next month" onClick={() => move(shiftMonth(date, 1))}>
                <PixelIcon name="cursor" size={20}/>
              </button>
            </div>
            <div className="deadline-days" role="group" aria-label={monthLabel.format(date)} onKeyDown={navigate}>
              {weekdays.map(name => <span key={name} aria-hidden="true">{name}</span>)}
              {Array.from({length: count}, (_, i) => {
                const day = new Date(year, month, i + 1)
                const id = localDate(day)
                return (
                  <button type="button" key={id} aria-label={dayLabel.format(day)} disabled={id < today}
                    aria-pressed={id === selected} aria-current={id === today ? 'date' : undefined}
                    ref={id === cursor ? active : undefined} tabIndex={id === cursor ? 0 : -1}
                    style={i === 0 ? {gridColumnStart: (first.getDay() + 6) % 7 + 1} : undefined}
                    onClick={() => choose(day)}>{i + 1}</button>
                )
              })}
            </div>
            <div className="deadline-quick">
              <button type="button" onClick={() => choose(now)}>Today</button>
              <button type="button" onClick={() => choose(nextWeek)}>In a week</button>
              <button type="button" onClick={() => choose(shiftMonth(now, 1))}>In a month</button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
