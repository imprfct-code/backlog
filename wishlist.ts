import type { Platform } from './shared.ts'

export type Wish = {
  title: string
  cover: string
  appId?: number
  psnId?: string
  platform?: Platform
  genre?: string
  release?: string
}

export type Dismissal = Wish & {dismissedAt: number}
export const dismissalPeriod = 14 * 24 * 60 * 60 * 1000

export function asWish({appId, title, cover, genre, release}: Wish): Wish {
  return {appId, title, cover, genre, release}
}

const date = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeZone: 'UTC'})

export function releaseDate(release?: string) {
  if (!release || !/^\d{4}-\d\d-\d\d$/.test(release)) return release
  const day = new Date(release)
  return day.getTime() > Date.now() ? date.format(day) : undefined
}

export function wishKeys(game: Wish & { externalId?: string }) {
  const appId = game.appId || (game.platform === 'Steam' ? Number(game.externalId) : null)
  const title = game.title.trim().toLowerCase()
  const titleKey = title.normalize('NFD').replace(/[^\p{L}\p{N}+#]/gu, '') || title
  return { appId: appId || null, titleKey, cover: game.cover || null }
}

export function sameGame(a: Wish, b: Wish): boolean {
  const left = wishKeys(a)
  const right = wishKeys(b)
  if (left.appId && right.appId) return left.appId === right.appId
  return (left.cover !== null && left.cover === right.cover) || left.titleKey === right.titleKey
}

export function lookup<T extends Wish>(items: T[]) {
  const index = new Map<string | number, T[]>()
  for (const item of items) {
    for (const key of Object.values(wishKeys(item))) {
      if (key === null) continue
      const bucket = index.get(key)
      if (bucket) bucket.push(item)
      else index.set(key, [item])
    }
  }
  return (wish: Wish) => {
    for (const key of Object.values(wishKeys(wish))) {
      if (key === null) continue
      const match = index.get(key)?.find(item => sameGame(item, wish))
      if (match) return match
    }
  }
}
