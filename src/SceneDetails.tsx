import { useState } from 'react'
import { Heart } from 'lucide-react'
import './scene-details.css'

export function SceneDetails({url, isDusk}: {url: string, isDusk: boolean}) {
  const [spark, setSpark] = useState(0)
  const scene = isDusk ? 'dusk' : /^\/backgrounds\/(night|coast|forest)\.webp$/.exec(url)?.[1]
  if (!scene) return null

  return (
    <div className="scene-effects">
      <div className="scene-art" data-art={scene}>
        {isDusk && <div className="embers"/>}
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
