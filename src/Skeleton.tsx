import type { Page } from './TopBar'
import './skeleton.css'

type View = Page | 'dialog' | 'lines' | 'rows' | 'image'

export function Skeleton({view = 'dialog'}: {view?: View}) {
  const lines = <span className="sk-lines"><i/><i/><i/></span>
  const row = <div className="sk-row"><i/>{lines}</div>
  const shelf = <div className="sk-covers">{Array.from({length: 7}, (_, i) => <i key={i}/>)}</div>
  return <div role="status" aria-busy="true" aria-label="Preparing content" className="skeleton" data-view={view}>
    {view === 'lines' ? lines : view === 'image' ? <i/> :
      view === 'rows' ? <>{row}{row}{row}</> :
      view === 'Tier list' ? <><i/><i/><i/><i/><i/></> :
      view === 'Statistics' ? <><i className="sk-heading"/><div className="sk-chart"><i/><i/><i/></div>{row}{row}</> :
      view === 'Profile' ? <><div className="sk-player"><i/>{lines}</div><i className="sk-heading"/>{row}{row}</> :
      view === 'Library' ? <><i className="sk-heading"/>{shelf}<i className="sk-heading"/>{shelf}</> :
      view === 'dialog' ? <><i className="sk-heading"/>{row}{lines}</> :
      <><i className="sk-heading"/>{row}{row}{row}</>}
  </div>
}
