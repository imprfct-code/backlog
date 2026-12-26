import type { Platform, Status } from './shared.ts'

export type ListRules = {
  title?: string
  tag?: string
  platform?: Platform
  status?: Status
  favorites?: boolean
  hoursLeft?: number
  achievements?: number
  any?: boolean
}

export type GameList = {
  id: string
  version: number
  name: string
  pinned: boolean
  ids: string[]
  rules?: ListRules
  excluded: string[]
}

export type ListChange = GameList | {id: string, version: number, remove: true}

function listNameKey(name: string) {
  return name.trim().normalize('NFKC').toLowerCase()
}

export function addGameToList(lists: GameList[], listId: string, gameId: string) {
  const target = lists.find(list => list.id === listId && !list.rules)
  if (!target || target.ids.length >= 20_000) return
  return lists.map(list => list === target ? {...list, ids: [...list.ids, gameId], version: list.version + 1} : list)
}

export function applyListChanges(lists: GameList[], changes: ListChange[]) {
  const saved = new Map(lists.map(list => [list.id, list]))
  for (const change of changes) {
    const previous = saved.get(change.id)
    if (change.version !== (previous?.version ?? 0)) throw new Error('Lists changed elsewhere. Reload the page and try again.')
    if ('remove' in change) saved.delete(change.id)
    else saved.set(change.id, {...change, version: change.version + 1})
  }
  const next = [...saved.values()]
  const names = new Set(next.map(list => listNameKey(list.name)))
  if (names.size !== next.length || names.has('all games')) throw new Error('Choose a different list name.')
  return next
}

export function pruneLists(lists: GameList[], removed: Set<string>) {
  const keep = (id: string) => !removed.has(id)
  return lists.map(list => {
    const ids = list.ids.filter(keep)
    const excluded = list.excluded.filter(keep)
    if (ids.length === list.ids.length && excluded.length === list.excluded.length) return list
    return {...list, ids, excluded, version: list.version + 1}
  })
}
