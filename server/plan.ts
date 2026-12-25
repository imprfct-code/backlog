import type { DatabaseSync } from 'node:sqlite'
import type { Express } from 'express'
import { z } from 'zod'
import type { Game, PlayPlan } from '../shared.ts'
import { requireUser } from './auth.ts'

const date = z.iso.date().refine(value => !value.startsWith('0000'))
const minutes = z.int().min(1).max(600_000)
const planInput = z.strictObject({
  start: date,
  deadline: date,
  budget: minutes,
  goal: z.enum(['main', 'extra', 'complete']),
  strategy: z.enum(['balanced', 'quantity', 'longest']),
  parallel: z.literal([1, 2, 3]),
  remaining: z.boolean(),
  includeStarted: z.boolean(),
  steps: z.array(z.strictObject({ id: z.string().min(1).max(128), minutes })).min(1).max(100),
}).refine(({ start, deadline, budget, steps }) =>
  start <= deadline &&
  new Set(steps.map(step => step.id)).size === steps.length &&
  steps.reduce((sum, step) => sum + step.minutes, 0) <= budget
)

export function readPlan(db: DatabaseSync, userId: string, games: Game[]): PlayPlan | null {
  const row = db.prepare('SELECT plan FROM play_plans WHERE user_id = ?').get(userId)
  if (!row) return null
  const plan: PlayPlan = JSON.parse(row.plan as string)
  plan.strategy ??= 'balanced'
  plan.parallel ??= 1
  const owned = new Set(games.map(game => game.id))
  plan.steps = plan.steps.filter(step => owned.has(step.id))
  return plan.steps.length ? plan : null
}

export function registerPlan(app: Express, db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS play_plans (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      plan TEXT NOT NULL
    )
  `)
  const save = db.prepare(`
    INSERT INTO play_plans (user_id, plan)
    SELECT $userId, $plan WHERE json_array_length($plan, '$.steps') = (
      SELECT count(*) FROM games WHERE user_id = $userId
      AND id IN (SELECT json_extract(value, '$.id') FROM json_each($plan, '$.steps'))
    )
    ON CONFLICT (user_id) DO UPDATE SET plan = excluded.plan
  `)
  const remove = db.prepare('DELETE FROM play_plans WHERE user_id = ?')

  app.put('/api/plan', requireUser, (req, res) => {
    const { data } = planInput.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Check the dates, time budget and games in your plan.' })
      return
    }
    const result = save.run({ userId: res.locals.user.id, plan: JSON.stringify(data) })
    if (!result.changes) {
      res.status(404).json({ error: 'One or more games were not found.' })
      return
    }
    res.sendStatus(204)
  })

  app.delete('/api/plan', requireUser, (_req, res) => {
    remove.run(res.locals.user.id)
    res.sendStatus(204)
  })
}
