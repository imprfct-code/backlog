import type { Express } from 'express'
import { z } from 'zod'
import { addGameToList, applyListChanges, pruneLists, type GameList } from '../lists.ts'
import { platforms, statuses } from '../shared.ts'
import { requireUser } from './auth.ts'
import type { Database } from './database.ts'

const rules = z.strictObject({
  title: z.string().trim().min(1).max(256).optional(),
  tag: z.string().trim().min(1).max(100).optional(),
  platform: z.enum(platforms).optional(),
  status: z.enum(statuses).optional(),
  favorites: z.literal(true).optional(),
  hoursLeft: z.number().positive().max(100_000).optional(),
  achievements: z.int().min(1).max(100).optional(),
  any: z.literal(true).optional(),
}).refine(value => Object.keys(value).some(key => key !== 'any'))

const gameIds = z.array(z.string().min(1).max(128)).max(20_000)
const reference = z.strictObject({ id: z.uuid(), version: z.int().nonnegative() })
const list = reference.extend({
  name: z.string().trim().min(1).max(60),
  pinned: z.boolean(),
  ids: gameIds,
  rules: rules.optional(),
  excluded: gameIds,
}).refine(({ rules, ids, excluded }) => {
  const all = [...ids, ...excluded]
  return (rules || !excluded.length) && all.length <= 20_000 && new Set(all).size === all.length
})
const changes = z.array(z.union([list, reference.extend({remove: z.literal(true)})])).min(1)
  .refine(items => new Set(items.map(item => item.id)).size === items.length)

export function readLists(db: Database, userId: string): GameList[] {
  return db.prepare('SELECT data FROM game_lists WHERE user_id = ? ORDER BY rowid').all(userId)
    .map(row => JSON.parse(row.data as string))
}

function store(db: Database, userId: string, before: GameList[], after: GameList[]) {
  const previous = new Set(before)
  const kept = new Set(after.map(list => list.id))
  const save = db.prepare(`
    INSERT INTO game_lists (user_id, id, data) VALUES (?, ?, ?)
    ON CONFLICT (user_id, id) DO UPDATE SET data = excluded.data
  `)
  for (const list of after) {
    if (!previous.has(list)) save.run(userId, list.id, JSON.stringify(list))
  }
  for (const list of before) {
    if (!kept.has(list.id)) db.prepare('DELETE FROM game_lists WHERE user_id = ? AND id = ?').run(userId, list.id)
  }
}

export function removeFromLists(db: Database, userId: string, ids: Set<string>) {
  const lists = readLists(db, userId)
  store(db, userId, lists, pruneLists(lists, ids))
}

export function appendGame(db: Database, userId: string, listId: string, gameId: string) {
  const previous = readLists(db, userId)
  const lists = addGameToList(previous, listId, gameId)
  if (lists) store(db, userId, previous, lists)
  return lists
}

export function registerLists(app: Express, db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_lists (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    )
  `)
  const owned = db.prepare('SELECT id FROM games WHERE user_id = ?')
  app.patch('/api/lists', requireUser, (req, res) => {
    const {data} = changes.safeParse(req.body)
    if (!data) {
      res.status(400).json({error: 'Check the list name, rules and selected games.'})
      return
    }
    const userId = res.locals.user.id
    const result = db.transaction(() => {
      const games = new Set(owned.all(userId).map(row => row.id))
      for (const item of data) {
        if ('remove' in item) continue
        if ([...item.ids, ...item.excluded].some(id => !games.has(id))) {
          return {error: 'One or more games are no longer in your library.'}
        }
      }
      const previous = readLists(db, userId)
      let lists: GameList[]
      try {
        lists = applyListChanges(previous, data)
      } catch (error) {
        return {error: (error as Error).message}
      }
      store(db, userId, previous, lists)
      return {lists}
    })
    res.status('error' in result ? 409 : 200).json(result)
  })
}
