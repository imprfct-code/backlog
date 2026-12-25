import type { Game, PlayPlan } from '../shared'

const maxSteps = 100

type Match = { game: Game, minutes: number }
type Route = {
  minutes: number
  count: number
  cost: number
  pick?: Match
  previous?: Route
}

function priority(game: Game) {
  const started = game.status === 'Paused' || game.minutes > 0
  const progress = game.status === 'Playing' ? 4 : Number(started)
  return progress + (game.favorite ? 2 : 0)
}

function order(picks: Match[]): PlayPlan['steps'] {
  picks.sort((a, b) => priority(b.game) - priority(a.game) || a.minutes - b.minutes)
  const steps = []
  let lastGenre = ''
  while (picks.length) {
    const rank = priority(picks[0].game)
    const next = picks.findIndex(({game}) => priority(game) === rank && game.genre !== lastGenre)
    const [{game, minutes}] = picks.splice(Math.max(0, next), 1)
    steps.push({ id: game.id, minutes })
    lastGenre = game.genre
  }
  return steps
}

function candidates(matches: Match[], budget: number, strategy: PlayPlan['strategy']) {
  const ranked = matches.filter(({minutes}) => Number.isInteger(minutes) && minutes > 0 && minutes <= budget)
  ranked.sort((a, b) => {
    const preference = priority(b.game) - priority(a.game)
    if (strategy === 'quantity') return a.minutes - b.minutes || preference
    if (strategy === 'longest') return b.minutes - a.minutes || preference
    return preference || a.minutes - b.minutes
  })
  const ids = new Set<string>()
  const titles = new Set<string>()
  const unique = ranked.filter(({game}) => {
    const title = game.title.replace(/[™®]/g, '').trim().toLowerCase()
    if (ids.has(game.id) || titles.has(title)) return false
    ids.add(game.id)
    titles.add(title)
    return true
  })
  return strategy === 'balanced' ? unique.sort((a, b) => b.minutes - a.minutes) : unique
}

export function buildSteps(
  matches: Match[],
  budget: number,
  strategy: PlayPlan['strategy'] = 'balanced',
): PlayPlan['steps'] {
  if (!Number.isFinite(budget) || budget <= 0) return []
  const options = candidates(matches, budget, strategy)
  if (strategy === 'balanced') return balancedSteps(options, budget)

  const steps = []
  let left = budget
  for (const {game, minutes} of options) {
    if (minutes > left) continue
    steps.push({ id: game.id, minutes })
    left -= minutes
    if (!left || steps.length === maxSteps) break
  }
  return steps
}

function balancedSteps(options: Match[], budget: number) {
  // Keep both ends of each time range. A slightly shorter route can fit one more game.
  const width = Math.max(1, Math.ceil(budget / 512))
  const empty: Route = { minutes: 0, count: 0, cost: 0 }
  const routes = [{ min: empty, max: empty }]

  function extend(previous: Route, pick: Match, cost: number) {
    const minutes = previous.minutes + pick.minutes
    if (minutes > budget || previous.count === maxSteps) return
    const slot = Math.ceil(minutes / width)
    const current = routes[slot]
    const repeat = pick.game.genre && pick.game.genre === previous.pick?.game.genre ? 1 : 0
    const totalCost = previous.cost + cost + repeat
    const min = !current || minutes < current.min.minutes ||
      (minutes === current.min.minutes && totalCost < current.min.cost)
    const max = !current || minutes > current.max.minutes ||
      (minutes === current.max.minutes && totalCost < current.max.cost)
    if (!min && !max) return
    const route = { minutes, count: previous.count + 1, cost: totalCost, pick, previous }
    routes[slot] = { min: min ? route : current.min, max: max ? route : current.max }
  }

  for (const pick of options) {
    const cost = 7 - priority(pick.game)
    // Walk backwards so a new route cannot pick the same game again.
    for (let i = routes.length - 1; i >= 0; i--) {
      if (!routes[i]) continue
      const { min, max } = routes[i]
      extend(max, pick, cost)
      if (min !== max) extend(min, pick, cost)
    }
  }

  // Skip a string of short games if they only fill the final 2% of the plan.
  let best = routes[routes.length - 1].max
  const threshold = best.minutes * 0.98
  for (const slot of routes) {
    if (slot && slot.max.minutes >= threshold && slot.max.count + 3 <= best.count) best = slot.max
  }
  const picks: Match[] = []
  for (let route: Route | undefined = best; route?.pick; route = route.previous) picks.push(route.pick)
  return order(picks)
}

export function localDate(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${String(date.getFullYear()).padStart(4, '0')}-${month}-${day}`
}

function schedule(plan: PlayPlan) {
  const loads = Array<number>(plan.parallel).fill(0)
  const tasks = plan.steps.map(({minutes}) => {
    const slot = loads.indexOf(Math.min(...loads))
    loads[slot] += minutes
    return { slot: slot + 1, finish: loads[slot] }
  })
  return { loads, tasks }
}

export function stepSlots(plan: PlayPlan): number[] {
  return schedule(plan).tasks.map(task => task.slot)
}

export function stepDates(plan: PlayPlan): string[] {
  // ISO dates parse at UTC midnight, so DST does not change the number of calendar days.
  const day = 86_400_000
  const start = Date.parse(plan.start)
  const days = (Date.parse(plan.deadline) - start) / day + 1
  const { loads, tasks } = schedule(plan)
  return tasks.map(({finish}) => {
    // Slots advance together until each runs out of games, sharing one budget.
    const elapsed = loads.reduce((sum, load) => sum + Math.min(load, finish), 0)
    const offset = Math.ceil(elapsed * days / plan.budget) - 1
    return new Date(start + offset * day).toISOString().slice(0, 10)
  })
}
