import { useEffect, useRef, useState } from 'react'
import { Heart } from 'lucide-react'
import { scenes } from '../profile'
import './scene-details.css'
import './scene.css'

type Scene = typeof scenes[number]['id']

export function Landscape({url}: {url: string}) {
  const scene = scenes.find(item => item.url === url)
  return (
    <div className="landscape" data-scene-id={scene && 'focus' in scene ? scene.id : undefined} aria-hidden="true">
      <div className="scenery" style={{backgroundImage: url ? 'url("' + url + '")' : 'none'}}>
        {scene && <SceneDetails key={url} scene={scene.id}/>}
      </div>
    </div>
  )
}

export function SceneDetails({scene, position}: {scene: Scene, position?: number}) {
  const [spark, setSpark] = useState(0)
  if (scene === 'plain' || scene === 'hela' || scene === 'stray') return null
  if (scene === 'aurora' || scene === 'lanterns' || scene === 'orbit') return <Sky scene={scene} position={position}/>

  return (
    <div className="scene-effects">
      <div className="scene-art" data-art={scene}>
        {scene === 'dusk' && <div className="embers"/>}
        {scene === 'night' && Array.from({length: 15}, (_, i) => (
          <i key={i} className="raindrop" style={{left: (45 + 3.7 * i) + '%', animationDelay: (-.37 * i) + 's'}}/>
        ))}
        {scene === 'forest' && <div className="fireflies"><i/><i/><i/><i/></div>}
        <div className="fire" onPointerDown={() => setSpark(n => n + 1)}>
          {spark > 0 && <span key={spark} onAnimationEnd={() => setSpark(0)}><Heart size={18} fill="currentColor"/></span>}
        </div>
      </div>
    </div>
  )
}

type Spark = {key: number, x: number, y: number}

function Sky({scene, position}: {scene: 'aurora' | 'lanterns' | 'orbit', position?: number}) {
  const surface = useRef<HTMLDivElement>(null)
  const [sparks, setSparks] = useState<Spark[]>([])
  useEffect(() => {
    const root = surface.current!
    const area = root.closest<HTMLElement>('.sky') ?? document.body
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let key = 0
    function showSpark(event: MouseEvent) {
      if (reduced.matches || event.defaultPrevented || !root.offsetWidth || !(event.target instanceof Element)) return
      if (event.target.closest('button, a, input, textarea, label, dialog, [role="dialog"], [role="menu"], .profile-artwork')) return
      const rect = root.getBoundingClientRect()
      const spark = {key: ++key, x: event.clientX - rect.left, y: event.clientY - rect.top}
      setSparks(list => [...list.slice(-4), spark])
    }
    area.addEventListener('click', showSpark)
    return () => area.removeEventListener('click', showSpark)
  }, [])

  const anchor = position === undefined ? undefined : {
    left: position + '%', top: position + '%', translate: `-${position}% -${position}%`,
  }
  return <div className="scene-effects" data-sky={scene} ref={surface}>
    <div className="scene-art" style={anchor}>
      {scene === 'aurora' && <div className="snowfall"><i/><i/><i/></div>}
      {scene === 'lanterns' && <div className="sky-lanterns"><i/><i/><i/></div>}
      {scene === 'orbit' && <div className="starlight"><i/><i/><i/></div>}
    </div>
    {sparks.map(({key, x, y}) => <div className="sky-spark" key={key} style={{left: x, top: y}}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget) setSparks(list => list.filter(item => item.key !== key))
      }}><i/><i/><i/></div>)}
  </div>
}
