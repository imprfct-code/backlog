function game(appId: number, title: string, genre: string, release: string) {
  return { appId, title, genre, release, cover: '/covers/' + appId + '.webp' }
}

export const upcoming = [
  game(2590240, 'METRO 2039', 'Shooter', '2027-02-04'),
  game(3558670, 'Tomb Raider: Legacy of Atlantis', 'Adventure', '2027-02-12'),
  game(2769570, 'Fable', 'Action RPG', '2027-02-23'),
  game(3230960, 'EXODUS', 'RPG', '2027-04-07'),
  game(3727390, 'The Expanse: Osiris Reborn', 'Action RPG', 'Q2 2027'),
  game(3994960, 'Intersecta', 'Adventure', '2027'),
]
