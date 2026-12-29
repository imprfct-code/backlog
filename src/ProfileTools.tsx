import { useState } from 'react'
import { ArrowDown, ArrowUp, Check, ImageUp, Plus, X } from 'lucide-react'
import { scenes, showcaseLimit, steamLink, psnLink, type ProfileSettings } from '../profile'
import type { Game } from '../shared'
import type { ImportSettings } from './Connections'
import { matchesTitle } from './games'
import { Cover, MoreButton, PlatformIcon } from './ui'

type Tools = {settings: ProfileSettings, change: (fields: Partial<ProfileSettings>) => void}
const colors = {Peach: '#ffab9d', Gold: '#ffcf83', Mint: '#80dcb7', Sky: '#91caff', Violet: '#ccaaff', Pink: '#ffacd4'}

function move<T>(items: T[], index: number, to: number) {
  const result = [...items]
  result.splice(to, 0, ...result.splice(index, 1))
  return result
}

function Order<T>({items, label, index, update, remove}: {
  items: T[], label: string, index: number, update: (items: T[]) => void, remove?: () => void
}) {
  return <span className="profile-order">
    {items.length > 1 && <>
      <button className="icon-btn" disabled={!index} aria-label={'Move ' + label + ' up'}
        onClick={() => update(move(items, index, index - 1))}><ArrowUp size={16}/></button>
      <button className="icon-btn" disabled={index === items.length - 1} aria-label={'Move ' + label + ' down'}
        onClick={() => update(move(items, index, index + 1))}><ArrowDown size={16}/></button>
    </>}
    {remove && <button className="icon-btn" aria-label={'Remove ' + label} onClick={remove}><X size={16}/></button>}
  </span>
}

export function Artwork({settings, change, upload, custom}: Tools & {upload: (file: File) => void, custom?: string}) {
  return <div className="profile-artwork game-panel">
    <div className="profile-scenes">
      <label className="profile-upload"><ImageUp size={19}/>Upload
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" aria-label="Upload background"
          onChange={event => {
            const file = event.target.files?.[0]
            if (file) upload(file)
            event.target.value = ''
          }}/>
      </label>
      {custom && <button aria-pressed={settings.banner === 'custom'} onClick={() => change({banner: 'custom'})}>
        <img src={custom} alt=""/><span>Custom</span>
      </button>}
      {scenes.map(scene => <button key={scene.id} aria-pressed={settings.banner === scene.id}
        onClick={() => {
          if (settings.banner !== scene.id) change({banner: scene.id, position: 'focus' in scene ? scene.focus : 50})
        }}>
        {scene.url && <img src={'/backgrounds/thumbs/' + scene.id + '.webp'} alt=""/>}<span>{scene.name}</span>
      </button>)}
    </div>
    <div className="profile-palette">
      <span>Accent</span>
      {Object.entries(colors).map(([name, color]) =>
        <button key={name} aria-label={name} aria-pressed={settings.accent === color}
          style={{background: color}} onClick={() => change({accent: color})}>
          {settings.accent === color && <Check size={17}/>}
        </button>)}
      {settings.banner !== 'plain' && <label>Position
        <input type="range" min={0} max={100} value={settings.position} onChange={event => change({position: Number(event.target.value)})}/>
      </label>}
    </div>
  </div>
}

export function Links({settings, change, profiles, hasTier}: Tools & {profiles?: ImportSettings['profiles'], hasTier: boolean}) {
  return <div className="link-fields game-panel">
    {(['Steam', 'PSN'] as const).map(platform => {
      const steam = platform === 'Steam'
      const field = steam ? 'steam' : 'psn'
      const linked = profiles?.[platform]
      const value = settings[field]
      const invalid = !!value && !(steam ? steamLink(value) : psnLink(value))
      return <div className="profile-link-field" key={field}>
        <PlatformIcon platform={platform}/>
        <input aria-label={platform + ' profile'} aria-invalid={invalid} value={value} autoCapitalize="off" spellCheck={false}
          placeholder={steam ? 'Steam profile URL or ID' : 'PSN online ID'}
          onChange={event => change({[field]: event.target.value})}/>
        {value ? <button className="icon-btn" aria-label={'Remove ' + platform + ' link'} onClick={() => change({[field]: ''})}>
          <X size={16}/>
        </button> : linked && <button className="link" onClick={() => change({[field]: linked})}>Use connected</button>}
      </div>
    })}
    <p className="muted">These links will be public. PSN opens on PSNProfiles.</p>
    {hasTier && <label className="row"><input type="checkbox" checked={settings.showTier}
      onChange={event => change({showTier: event.target.checked})}/>Link to my tier list</label>}
  </div>
}

export function ShowcaseEditor({games, settings, change}: Tools & {games: Game[]}) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(20)
  const [picking, setPicking] = useState(false)
  const {showcase} = settings
  const available = games.filter(game => !showcase.includes(game.id) && matchesTitle(game.title, query))
  return <>
    <div className="showcase">
      {showcase.map((id, index) => {
        const game = games.find(item => item.id === id)
        if (!game) return null
        return <div key={id} className="showcase-choice" draggable
          onDragStart={event => event.dataTransfer.setData('application/x-showcase-game', id)}
          onDragOver={event => event.preventDefault()} onDrop={event => {
            event.preventDefault()
            const from = showcase.indexOf(event.dataTransfer.getData('application/x-showcase-game'))
            if (from >= 0) change({showcase: move(showcase, from, index)})
          }}>
          <span className="poster"><Cover game={game}/></span>
          <Order items={showcase} index={index} label={game.title} update={showcase => change({showcase})}
            remove={() => change({showcase: showcase.filter(item => item !== id)})}/>
          <bdi>{game.title}</bdi>
        </div>
      })}
      {showcase.length < showcaseLimit && <button className="add-cover" aria-expanded={picking} onClick={() => setPicking(!picking)}>
        {picking ? <><Check/>Done</> : <><Plus/>Add games</>}
      </button>}
    </div>
    {picking && showcase.length < showcaseLimit && <div className="cover-picker">
      <input type="search" aria-label="Find games" placeholder="Find a game in your library" value={query}
        onChange={event => {setQuery(event.target.value); setLimit(20)}}/>
      <div className="cover-results">
        {available.slice(0, limit).map(game => <button key={game.id} onClick={() => change({showcase: [...showcase, game.id]})}>
          <span className="mini"><Cover game={game}/></span>
          <span><bdi>{game.title}</bdi><small>{game.platform}</small></span><Plus size={16}/>
        </button>)}
        {!available.length && <p className="muted">No matching games.</p>}
        {available.length > limit && <MoreButton onClick={() => setLimit(limit + 20)}/>}
      </div>
    </div>}
  </>
}
