export type GameRole = 'main' | 'side'

export function playStyle(tags: Iterable<string>, role: GameRole) {
  const labels = [...tags]
  // Store tags are ordered. A genre far down the list can be a minor activity.
  const primary = labels.slice(0, 5)
  const has = (...names: string[]) => names.some(name => labels.includes(name))
  const leads = (...names: string[]) => names.some(name => primary.includes(name))
  if (has('moba', 'e-sports', 'battle royale', 'mmorpg', 'massively multiplayer', 'multiplayer only',
    'social deduction', 'competitive', 'team-based', 'extraction shooter')) return
  if (leads('pvp', 'party game') || labels[0] === 'multiplayer') return

  const run = leads('roguelike', 'action roguelike', 'rogue-lite', 'roguelite', 'roguelike deckbuilder')
  const race = leads('racing') && !has('shooter', 'fighting') && !leads('adventure', 'rpg')
  const calm = has('relaxing', 'cozy', 'wholesome', 'farming sim')
  const light = has('family friendly') && has('platformer', 'comedy', 'cute')
  if (leads('online co-op') && !calm) return
  const intense = has('horror', 'survival horror', 'souls-like', 'precision platformer', 'unforgiving') ||
    leads('psychological horror')
  const strategy = has('grand strategy', '4x', 'automation', 'rts', 'real time strategy (rts)', 'turn-based tactics')
  const story = has('story rich', 'narrative', 'visual novel', 'cinematic')
  const mystery = leads('detective', 'investigation', 'mystery') || has('mystery') && has('puzzle')

  if (role === 'main') {
    if (mystery) return {score: 1, reason: 'A mystery to unravel'}
    if (strategy) return {score: .95, reason: 'Long-term planning'}
    if (race || (run && !story && !intense)) return
    if (story && !calm && (!light || leads('story rich'))) return {score: .95, reason: 'A story to follow'}
    if (intense || has('difficult')) return {score: .85, reason: 'A challenge that takes focus'}
    if (calm || light || leads('casual', 'arcade', 'sports')) return
    if (leads('open world', 'exploration', 'metroidvania')) return {score: .85, reason: 'A world to explore'}
    if (has('rpg', 'action rpg', 'crpg', 'jrpg')) return {score: .8, reason: 'Character progression'}
    if (leads('strategy', 'turn-based strategy', 'management')) return {score: .65, reason: 'Strategic planning'}
    if (leads('action-adventure', 'adventure')) return {score: .5, reason: 'An adventure to focus on'}
    return
  }

  if (intense || strategy || mystery) return
  if (race) return {score: .95, reason: 'Play one race at a time'}
  if (leads('difficult')) return
  if (run) return {score: has('difficult') && !calm ? .6 : .9, reason: 'Self-contained runs'}
  if (has('difficult', 'pvp', 'survival')) return
  if (calm) return {score: 1, reason: 'A relaxed pace'}
  if (light) return {score: .9, reason: 'Lighthearted play'}
  if (story || has('shooter', 'fighting', 'tactical')) return
  if (leads('rhythm')) return {score: .85, reason: 'Rhythm-based play'}
  if (leads('sports') && !has('strategy')) return {score: .8, reason: 'One event at a time'}
  if (leads('arcade', 'score attack')) return {score: .75, reason: 'Arcade-style play'}
  if (leads('casual')) return {score: .65, reason: 'Casual play'}
  if (leads('platformer', '3d platformer') && !has('metroidvania', 'puzzle', 'action')) {
    return {score: .5, reason: 'Level-by-level play'}
  }
}
