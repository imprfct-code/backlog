function game(appId: number, title: string, genre: string) {
  return { appId, title, genre, cover: '/covers/' + appId + '.webp' }
}

export const upcoming = [
  game(2590240, 'METRO 2039', 'Shooter'),
  game(3558670, 'Tomb Raider: Legacy of Atlantis', 'Adventure'),
  game(2769570, 'Fable', 'Action RPG'),
  game(3230960, 'EXODUS', 'RPG'),
  game(3727390, 'The Expanse: Osiris Reborn', 'Action RPG'),
  game(3994960, 'Intersecta', 'Adventure'),
]
