import type { Page } from './TopBar'
import './skeleton.css'

type View = Page | 'game' | 'dialog' | 'lines' | 'rows' | 'image' | 'spotlight'

export function Skeleton({view = 'dialog', compact}: {view?: View, compact?: boolean}) {
  const lines = <span className="sk-lines"><i/><i/><i/></span>
  const row = <div className="sk-row"><i/>{lines}</div>
  const shelf = <div className="sk-covers">{Array.from({length: 7}, (_, i) => <i key={i}/>)}</div>
  const className = view === 'spotlight' ? 'spotlight skeleton' : 'skeleton'
  return <div role="status" aria-busy="true" aria-label="Preparing content" className={className} data-view={view} data-compact={compact}>
    {view === 'spotlight' ? <>
      <i className="case"/><div className="spotlight-text"><i/><i/><i/><i/></div>
    </> : view === 'game' ? <>
      <i className="sk-gallery"/>
      <div className="sk-game-info">
        <div className="sk-row"><i/>{lines}</div>
        {!compact && <div className="sk-chart"><i/><i/><i/></div>}
        {lines}
      </div>
    </> : view === 'lines' ? lines : view === 'image' ? <i/> :
      view === 'rows' ? <>{row}{row}{row}</> :
      view === 'Tier list' ? <><i/><i/><i/><i/><i/></> :
      view === 'Statistics' ? <><i className="sk-heading"/><div className="sk-chart"><i/><i/><i/></div>{row}{row}</> :
      view === 'Profile' ? <><div className="sk-player"><i/>{lines}</div><i className="sk-heading"/>{row}{row}</> :
      view === 'Library' ? <><i className="sk-heading"/>{shelf}<i className="sk-heading"/>{shelf}</> :
      view === 'Discover' ? <>
        <div className="sk-picks"><i className="sk-heading"/><i/>
          <div><i/>{lines}</div><div><i/>{lines}</div>
        </div>
        <div className="sk-watch"><i className="sk-heading"/>{row}{row}{row}</div>
      </> : view === 'Wishlist' ? <>
        <i className="sk-heading"/><i className="sk-search"/>
        <div className="sk-wishes">{row}{row}{row}{row}{row}{row}</div>
      </> : <><i className="sk-heading"/>{row}{lines}</>}
  </div>
}
