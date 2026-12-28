import type { FeedReview, Game, User } from './shared.ts'

export const scenes = [
  { id: 'dusk', name: 'Dusk', url: '/dusk.webp' },
  { id: 'night', name: 'Night', url: '/backgrounds/night.webp' },
  { id: 'coast', name: 'Coast', url: '/backgrounds/coast.webp' },
  { id: 'forest', name: 'Forest', url: '/backgrounds/forest.webp' },
  { id: 'plain', name: 'Plain black', url: '' },
] as const

export const profileSections = ['Showcase', 'Now playing', 'Reviews'] as const
export type Section = typeof profileSections[number]
export const showcaseLimit = 12
export type ProfileGame = Pick<Game, 'title' | 'cover' | 'platform'>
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
  sections: Section[]
}

export const defaultProfile: ProfileSettings = {
  bio: '', headline: '', banner: 'dusk', position: 50, accent: '#ffab9d',
  showAvatar: false, showPlaying: false, showTier: true,
  showcaseTitle: 'Showcase', showcase: [], sections: [...profileSections],
}

export type PlayerProfile = Pick<User, 'name' | 'username' | 'avatar'> & {
  settings: ProfileSettings
  bannerUrl?: string
  hasTier: boolean
  published: boolean
  showcase: ProfileGame[]
  playing: ProfileGame[]
  reviews: FeedReview[]
}
