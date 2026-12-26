import { useMemo, useRef, useState } from 'react'
import { addGameToList, applyListChanges, pruneLists, type GameList, type ListChange, type ListRules } from '../lists'
import type { Game, GameTimes } from '../shared'
import { api } from './api'
import { listView } from './listGames'
import type { LibraryQuery } from './navigation'

const guestKey = 'backlog.guest.lists'

function guestLists(): GameList[] {
  return JSON.parse(localStorage.getItem(guestKey) ?? '[]')
}

export type ListPanel =
  | {type: 'browse'}
  | {type: 'edit', list?: GameList, ids?: string[], rules?: ListRules, chooseGames?: boolean}
  | {type: 'assign', games: Game[], done?: () => void}

export type Lists = ReturnType<typeof useLists>

export function useLists(games: Game[], times: Record<string, GameTimes> | null | undefined,
  tags: Record<string, string[]> | undefined, query: LibraryQuery, guest: boolean) {
  const [items, setItems] = useState<GameList[]>([])
  const [panel, open] = useState<ListPanel>()
  const session = useRef(0)
  const library = useMemo(() => ({games, times, tags, byId: new Map(games.map(game => [game.id, game]))}), [games, times, tags])
  const views = useMemo(() => items.map(list => listView(list, library))
    .sort((a, b) => Number(b.list.pinned) - Number(a.list.pinned) || a.list.name.localeCompare(b.list.name)), [items, library])
  const active = views.find(view => view.list.id === query.params.get('list'))

  function load(lists?: GameList[]) {
    session.current++
    open(undefined)
    setItems(lists ?? guestLists())
  }

  function store(lists: GameList[]) {
    if (guest) localStorage.setItem(guestKey, JSON.stringify(lists))
    setItems(lists)
  }

  async function save(changes: ListChange[]) {
    const request = session.current
    const lists = guest ? applyListChanges(guestLists(), changes)
      : (await api<{lists: GameList[]}>('/api/lists', 'PATCH', changes)).lists
    if (request !== session.current) throw new Error('The library has changed.')
    store(lists)
  }

  function forget(ids: Set<string>) {
    if (items.length) store(pruneLists(guest ? guestLists() : items, ids))
  }

  function added(listId: string, gameId: string, saved?: GameList[]) {
    const lists = guest ? addGameToList(guestLists(), listId, gameId) : saved
    if (!lists) throw new Error('Choose another list or add the game without a list.')
    store(lists)
  }

  function select(id: string) {
    query.update({list: id, q: '', genre: '', platform: '', status: '', favorites: '', left: '', sort: ''})
    open(undefined)
  }

  return {library, views, active, load, save, forget, added, panel, open, select}
}
