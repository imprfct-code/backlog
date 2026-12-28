import type { Express } from 'express'
import { z } from 'zod'
import { prunePlan, type Game, type PlayPlan } from '../shared.ts'
import type { Database } from './database.ts'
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

export function storedPlan(db: Database, userId: string): PlayPlan | null {
  const row = db.prepare('SELECT plan FROM play_plans WHERE user_id = ?').get(userId)
  if (!row) return null
  const plan: PlayPlan = JSON.parse(row.plan as string)
  plan.strategy ??= 'balanced'
  plan.parallel ??= 1
  return plan
}

export function readPlan(db: Database, userId: string, games: Game[]) {
  return prunePlan(storedPlan(db, userId), games)
}

export function removeFromPlan(db: Database, userId: string, ids: Set<string>) {
  const plan = storedPlan(db, userId)
  if (!plan) return
  const steps = plan.steps.filter(step => !ids.has(step.id))
  if (steps.length === plan.steps.length) return
  if (steps.length) {
    db.prepare('UPDATE play_plans SET plan = ? WHERE user_id = ?').run(JSON.stringify({ ...plan, steps }), userId)
  } else {
    db.prepare('DELETE FROM play_plans WHERE user_id = ?').run(userId)
  }
}

export function registerPlan(app: Express, db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS play_plans (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      plan TEXT NOT NULL
    )
  `)
  const save = db.prepare(`
    INSERT INTO play_plans (user_id, plan)
    SELECT ?1, ?2 WHERE json_array_length(?2, '$.steps') = (
      SELECT count(*) FROM visible_games WHERE user_id = ?1
      AND json_extract(game, '$.status') != 'Continuous'
      AND id IN (SELECT json_extract(value, '$.id') FROM json_each(?2, '$.steps'))
    )
    ON CONFLICT (user_id) DO UPDATE SET plan = excluded.plan RETURNING user_id
  `)
  const remove = db.prepare('DELETE FROM play_plans WHERE user_id = ?')

  app.put('/api/plan', requireUser, (req, res) => {
    const { data } = planInput.safeParse(req.body)
    if (!data) {
      res.status(400).json({ error: 'Check the dates, time budget and games in your plan.' })
      return
    }
    if (!save.get(res.locals.user.id, JSON.stringify(data))) {
      res.status(404).json({ error: 'One or more games are no longer available for this plan.' })
      return
    }
    res.sendStatus(204)
  })

  app.delete('/api/plan', requireUser, (_req, res) => {
    remove.run(res.locals.user.id)
    res.sendStatus(204)
  })
}
