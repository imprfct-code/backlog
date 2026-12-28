import type { Game } from './shared.ts'

export type Month = { minutes?: number, earned?: number, played?: boolean, finished?: boolean }
export type Finish = { year: number, month: number | null }

export function monthKey(time: number) {
  return new Date(time).toISOString().slice(0, 7)
}

function record(game: Game, month: string, delta: Month): Game {
  const activity = {...game.activity}
  const entry = {...activity[month]}
  if (delta.minutes) entry.minutes = (entry.minutes ?? 0) + delta.minutes
  if (delta.earned) entry.earned = (entry.earned ?? 0) + delta.earned
  if (delta.played) entry.played = true
  activity[month] = entry
  return {...game, activity}
}

export function setFinish(game: Game, {year, month}: Finish): Game {
  const activity = {...game.activity}
  for (const [key, entry] of Object.entries(activity)) {
    if (!key.startsWith(year + '-') || !entry.finished) continue
    activity[key] = {...entry}
    delete activity[key].finished
    if (!Object.keys(activity[key]).length) delete activity[key]
  }
  if (month) {
    const key = monthKey(Date.UTC(year, month - 1))
    activity[key] = {...activity[key], finished: true}
  }
  return {...game, activity}
}

function preserveLastPlay(game: Game, previous?: Game) {
  if (!previous?.lastPlayed || previous.lastPlayed === game.lastPlayed) return game
  const month = monthKey(previous.lastPlayed)
  return game.lastPlayed && month === monthKey(game.lastPlayed) ? game : record(game, month, {played: true})
}

function markFinished(game: Game, time: number) {
  const date = new Date(time)
  const year = date.getUTCFullYear()
  const recorded = Object.entries(game.activity ?? {}).some(([key, entry]) => key.startsWith(year + '-') && entry.finished)
  return recorded ? game : setFinish(game, {year, month: date.getUTCMonth() + 1})
}

export function trackEdit(game: Game, previous?: Game, minutes?: number): Game {
  let next = preserveLastPlay(game, previous)
  if (minutes && game.lastPlayed) next = record(next, monthKey(game.lastPlayed), {minutes})
  if (game.statusMode === 'manual' && game.status === 'Beaten' && previous?.status !== 'Beaten') {
    return markFinished(next, Date.now())
  }
  return next
}

export function trackSync(game: Game, previous?: Game): Game {
  const next = preserveLastPlay(game, previous)
  if (!previous?.externalId) return next
  // PSN can send a trophy list before the first play history snapshot.
  const hasBaseline = previous.platform !== 'PSN' || previous.psnPlayId || previous.minutes || previous.lastPlayed
  const minutes = hasBaseline ? Math.max(0, game.minutes - previous.minutes) : 0
  const earned = previous.earned === undefined ? 0 : Math.max(0, (game.earned ?? 0) - previous.earned)
  if (!minutes && !earned) return next
  const played = game.lastPlayed && game.lastPlayed !== previous.lastPlayed && game.lastPlayed <= Date.now()
    ? game.lastPlayed : Date.now()
  const finished = earned > 0 && game.status === 'Beaten' && previous.status !== 'Beaten'
  const tracked = record(next, monthKey(played), {minutes, earned})
  return finished ? markFinished(tracked, played) : tracked
}
