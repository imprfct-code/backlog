import type { FeedReview, Game, User } from './shared.ts'

export const scenes = [
  { id: 'dusk', name: 'Dusk', url: '/dusk.webp' },
  { id: 'night', name: 'Night', url: '/backgrounds/night.webp' },
  { id: 'coast', name: 'Coast', url: '/backgrounds/coast.webp' },
  { id: 'forest', name: 'Forest', url: '/backgrounds/forest.webp' },
  { id: 'plain', name: 'Plain black', url: '' },
] as const

export const profileSections = ['Showcase', 'Now playing', 'Reviews'] as const
export const profileWidgets = ['Top tier', 'Most played', 'Trophy case', 'Favorites'] as const
export type Widget = typeof profileWidgets[number]
export const showcaseLimit = 12
export type ProfileGame = Pick<Game, 'title' | 'cover' | 'platform'>
export type Highlight = ProfileGame & {value?: string}

export type ProfileSettings = {
  bio: string
  headline: string
  banner: typeof scenes[number]['id'] | 'custom'
  position: number
  accent: string
  showAvatar: boolean
  showPlaying: boolean
  showTier: boolean
  showcaseTitle: string
  showcase: string[]
  sections: typeof profileSections[number][]
  widgets: Widget[]
  steam: string
  psn: string
}

export const defaultProfile: ProfileSettings = {
  bio: '', headline: '', banner: 'dusk', position: 50, accent: '#ffab9d',
  showAvatar: false, showPlaying: false, showTier: true,
  showcaseTitle: 'Showcase', showcase: [], sections: [...profileSections],
  widgets: ['Top tier'], steam: '', psn: '',
}

export type PlayerProfile = Pick<User, 'name' | 'username' | 'avatar'> & {
  settings: ProfileSettings
  bannerUrl?: string
  hasTier: boolean
  published: boolean
  showcase: ProfileGame[]
  playing: ProfileGame[]
  highlights: Partial<Record<Widget, Highlight[]>>
  reviews: FeedReview[]
}

export function steamLink(value: string) {
  const input = value.trim()
  const match = /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/(id|profiles)\/([\w-]{1,64})(?:\/games)?\/?(?:[?#].*)?$/i.exec(input)
  const id = match?.[2] ?? input
  const numeric = /^\d{17}$/.test(id)
  const type = match?.[1].toLowerCase() ?? (numeric ? 'profiles' : 'id')
  if (!/^[\w-]{1,64}$/.test(id) || (type === 'profiles' && !numeric)) return ''
  return 'https://steamcommunity.com/' + type + '/' + id
}

export function psnLink(value: string) {
  const id = value.trim().replace(/^(?:https?:\/\/)?(?:www\.)?psnprofiles\.com\//i, '').replace(/\/$/, '')
  return /^[a-z][\w-]{2,15}$/i.test(id) ? 'https://psnprofiles.com/' + id : ''
}

export function highlights(games: Game[], widgets: Widget[]) {
  const result: PlayerProfile['highlights'] = {}
  function pick({title, cover, platform}: Game): ProfileGame {
    return {title, cover, platform}
  }
  if (widgets.includes('Most played')) {
    result['Most played'] = games.filter(game => game.minutes > 0).sort((a, b) => b.minutes - a.minutes)
      .slice(0, 3).map(game => ({...pick(game), value: game.minutes < 60 ? game.minutes + 'm' : Math.round(game.minutes / 60) + 'h'}))
  }
  if (widgets.includes('Trophy case')) {
    const score = (game: Game) => (game.earned ?? 0) / (game.total || 1)
    result['Trophy case'] = games.filter(game => game.total && game.earned)
      .sort((a, b) => score(b) - score(a) || (b.earned ?? 0) - (a.earned ?? 0))
      .slice(0, 3).map(game => ({...pick(game), value: game.earned + '/' + game.total}))
  }
  if (widgets.includes('Favorites')) result.Favorites = games.filter(game => game.favorite).slice(0, 6).map(pick)
  return result
}
