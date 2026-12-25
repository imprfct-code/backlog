import { upcoming } from './upcoming.ts'
import type { CatalogGame, GameInput } from './shared.ts'

export function validCover(value: string) {
  if (!value || catalog.some(game => game.cover === value) || upcoming.some(game => game.cover === value)) return true
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    /\.(steamstatic\.com|playstation\.com|playstation\.net|sonyentertainmentnetwork\.com)$/.test(url.hostname)
}

function game(appId: number, title: string, hours: number, genre: string): CatalogGame {
  return { appId, title, hours, genre, cover: `/covers/${appId}.webp` }
}

export function catalogId(game: Pick<GameInput, 'cover' | 'title'>) {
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
