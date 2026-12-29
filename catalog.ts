import { upcoming } from './upcoming.ts'
import type { CatalogGame, GameInput } from './shared.ts'

export const watchDogs = {appId: 243470, cover: '/covers/243470.jpg'}

export function steamCover(appId: number, file = 'library_600x900.jpg') {
  if (appId === watchDogs.appId) return watchDogs.cover
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/${file}`
}

export function coverSource({title, cover}: Pick<GameInput, 'title' | 'cover'>) {
  // Older imports still point at Steam's retired poster.
  if (cover.includes('/steam/apps/' + watchDogs.appId + '/') ||
      (!cover && /^watch[ _]dogs[®™]?$/i.test(title))) return watchDogs.cover
  return cover
}

export function validCover(value: string) {
  if (!value || value === watchDogs.cover || catalog.some(game => game.cover === value) || upcoming.some(game => game.cover === value)) return true
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    /\.(steamstatic\.com|playstation\.com|playstation\.net|sonyentertainmentnetwork\.com)$/.test(url.hostname)
}

function game(appId: number, title: string, hours: number, genre: string): CatalogGame {
  return { appId, title, hours, genre, cover: `/covers/${appId}.webp` }
}

export function catalogId(game: {title: string, cover: string, platform?: string | null, externalId?: string, appId?: number}) {
  if (game.appId) return game.appId
  if (game.platform === 'Steam' && game.externalId && /^[1-9]\d{0,9}$/.test(game.externalId)) return Number(game.externalId)
  const steam = game.cover.match(/\.steamstatic\.com\/.*?apps\/([1-9]\d{0,9})\//)
  if (steam) return Number(steam[1])
  if (coverSource(game) === watchDogs.cover) return watchDogs.appId
  const match = (entry: Pick<GameInput, 'title' | 'cover'>) => entry.cover === game.cover || entry.title === game.title
  return catalog.find(match)?.appId ?? upcoming.find(match)?.appId
}

export const catalog: CatalogGame[] = [
  game(1245620, 'Elden Ring', 60, 'Action RPG'),
  game(1145360, 'Hades', 23, 'Roguelike'),
  game(367520, 'Hollow Knight', 27, 'Metroidvania'),
  game(1091500, 'Cyberpunk 2077', 26, 'Action RPG'),
  game(1174180, 'Red Dead Redemption 2', 50, 'Adventure'),
  game(2215430, 'Ghost of Tsushima', 25, 'Adventure'),
  game(1332010, 'Stray', 5, 'Adventure'),
  game(504230, 'Celeste', 8, 'Platformer'),
  game(1086940, "Baldur's Gate 3", 70, 'RPG'),
  game(814380, 'Sekiro: Shadows Die Twice', 30, 'Action'),
  game(1888930, 'The Last of Us Part I', 15, 'Adventure'),
  game(383870, 'Firewatch', 4, 'Adventure'),
  game(1055540, 'A Short Hike', 2, 'Adventure'),
  game(638230, 'Journey', 2, 'Adventure'),
  game(683320, 'GRIS', 4, 'Platformer'),
  game(400, 'Portal', 3, 'Puzzle'),
  game(304430, 'INSIDE', 4, 'Puzzle'),
  game(501300, 'What Remains of Edith Finch', 2, 'Adventure'),
  game(1903340, 'Clair Obscur: Expedition 33', 30, 'RPG'),
  game(2358720, 'Black Myth: Wukong', 36, 'Action RPG'),
  game(1593500, 'God of War', 21, 'Action'),
  game(1817070, "Marvel's Spider-Man Remastered", 17, 'Action'),
  game(753640, 'Outer Wilds', 17, 'Adventure'),
  game(620, 'Portal 2', 9, 'Puzzle'),
  game(632470, 'Disco Elysium', 24, 'RPG'),
  game(268910, 'Cuphead', 11, 'Platformer'),
  game(2208920, "Assassin's Creed Valhalla", 61, 'Action RPG'),
  game(2050650, 'Resident Evil 4', 16, 'Horror'),
  game(292030, 'The Witcher 3: Wild Hunt', 52, 'RPG'),
  game(588650, 'Dead Cells', 15, 'Roguelike'),
  game(782330, 'DOOM Eternal', 14, 'Shooter'),
  game(264710, 'Subnautica', 30, 'Survival'),
]
