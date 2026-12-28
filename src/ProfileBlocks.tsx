import { ArtworkImage } from './ui'
import { useState } from 'react'
import { Popover } from '@base-ui/react/popover'
import {
  ArrowDown, ArrowUp, ArrowUpRight, BookHeart, Check, Clock3, Ellipsis, Gamepad2, Heart, ImagePlus, Link, ListOrdered, Plus, Trash2, Trophy, Type,
} from 'lucide-react'
import { blockLimit, externalLink, profileWidgets, type BlockKind, type ProfileBlock } from '../profile'

export const widgetIcons = {'Top tier': ListOrdered, 'Most played': Clock3, 'Trophy case': Trophy, Favorites: Heart}
const icons = {Image: ImagePlus, Text: Type, Link, Showcase: BookHeart, 'Now playing': Gamepad2, ...widgetIcons}
const descriptions = {
  Image: 'Photos, stickers & GIFs', Text: 'A note or quote', Link: 'A site or social profile',
  Showcase: 'Hand-picked games', 'Now playing': 'Games in progress', 'Top tier': 'Your highest ranked games',
  'Most played': 'Games and hours played', 'Trophy case': 'Achievement progress', Favorites: 'Games you love',
}
const choices = ['Image', 'Text', 'Link', 'Showcase', 'Now playing', ...profileWidgets] as const

export function AddBlock({blocks, hasTier, add}: {blocks: ProfileBlock[], hasTier: boolean, add: (kind: BlockKind) => void}) {
  const [open, setOpen] = useState(false)
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger className="tool add-block" disabled={blocks.length >= blockLimit}>
      <Plus size={18}/><span>Add block</span>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner className="block-popover" side="top" sideOffset={16} collisionPadding={10}>
        <Popover.Popup className="block-panel block-menu">
          <Popover.Title>Add to profile</Popover.Title>
          {choices.map(kind => {
            if (kind === 'Top tier' && !hasTier) return null
            if (blocks.some(item => item.id === kind)) return null
            const Icon = icons[kind]
            return <button key={kind} onClick={() => {setOpen(false); add(kind)}}>
              <Icon size={20}/>
              <span>{kind === 'Image' ? 'Image or GIF' : kind}<small>{descriptions[kind]}</small></span>
            </button>
          })}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>
}

type Options = {
  block: ProfileBlock
  order?: {up?: () => void, down?: () => void}
  change: (fields: Partial<ProfileBlock>) => void
  remove: () => void
  replaceImage: () => void
}

export function BlockOptions({block, order, change, remove, replaceImage}: Options) {
  const image = block.kind === 'Image'
  const writing = block.kind === 'Text' || block.kind === 'Link'
  function options(label: string, key: 'surface' | 'size' | 'fit' | 'align', values: string[]) {
    return <div className="block-setting">
      <span>{label}</span>
      <div>{values.map(value => <button key={value} aria-pressed={(block[key] ?? values[0]) === value}
        onClick={() => change({[key]: value})}>{value}</button>)}</div>
    </div>
  }
  return <Popover.Root>
    <Popover.Trigger className="block-options" aria-label={block.kind + ' options'} title="Customize block"><Ellipsis size={18}/></Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner className="block-popover" align="end" sideOffset={6} collisionPadding={10}>
        <Popover.Popup className="block-panel">
          <Popover.Title>{image ? 'Image or GIF' : block.kind}</Popover.Title>
          {image && <>
            <button className="tool" onClick={replaceImage}><ImagePlus size={16}/>Replace image</button>
            <input placeholder="Add a caption" aria-label="Caption" value={block.text ?? ''} maxLength={180}
              onChange={e => change({text: e.target.value})}/>
            <input placeholder="Optional link" aria-label="Image link" value={block.url ?? ''} maxLength={2048}
              onChange={e => change({url: e.target.value})}/>
            {options('Image fit', 'fit', ['cover', 'contain', 'fill'])}
          </>}
          {writing && <>
            {options('Text size', 'size', ['medium', 'small', 'large'])}
            {options('Alignment', 'align', ['left', 'center', 'right'])}
          </>}
          {options('Background', 'surface', ['clear', 'glass', 'accent'])}
          {order ? <div className="row">
            <Popover.Close className="btn wide" disabled={!order.up} onClick={order.up}><ArrowUp size={16}/>Move up</Popover.Close>
            <Popover.Close className="btn wide" disabled={!order.down} onClick={order.down}><ArrowDown size={16}/>Move down</Popover.Close>
          </div> : <div className="block-width" role="group" aria-label="Block width">
            {[4, 6, 8, 12].map(width => <button key={width} aria-pressed={block.width === width}
              onClick={() => change({width, x: Math.min(block.x, 12 - width)})}>
              {block.width === width && <Check size={13}/>}{{4: '⅓', 6: '½', 8: '⅔', 12: 'Full'}[width]}
            </button>)}
          </div>}
          {(!!block.height || !!block.space) && <button className="tool" onClick={() => change({height: undefined, space: 0})}>Auto height & spacing</button>}
          {block.kind !== 'Profile' && block.kind !== 'Reviews' &&
            <button className="tool remove-block" onClick={remove}><Trash2 size={15}/>Remove block</button>}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>
}

export function CustomBlock({block, src, change}: {
  block: ProfileBlock, src?: string, change?: (values: Partial<ProfileBlock>) => void
}) {
  const url = externalLink(block.url ?? '')
  const link = block.kind === 'Link'
  if (block.kind === 'Image') {
    const picture = <>
      <ArtworkImage src={src} style={{objectFit: block.fit ?? 'cover'}} alt={block.text ?? ''} draggable={false} loading="lazy"/>
      {block.text && <span>{block.text}</span>}
    </>
    return url && !change ? <a className="block-picture" href={url} target="_blank" rel="noreferrer"
      aria-label={block.text || url}>{picture}</a> : <div className="block-picture">{picture}</div>
  }
  const text = block.text || (url ? new URL(url).hostname : '')
  return <div className="block-writing" data-size={block.size} style={{textAlign: block.align}}>
    {change ? <>
      <textarea aria-label={link ? 'Link title' : 'Text'} rows={1} dir="auto" maxLength={link ? 120 : 2000}
        placeholder={link ? 'Link title' : 'Write something…'} value={block.text ?? ''} onChange={e => change({text: e.target.value})}/>
      {link && <input placeholder="https://" aria-label="Link address" aria-invalid={!!block.url && !url} value={block.url ?? ''} maxLength={2048}
        onChange={e => change({url: e.target.value})}/>}
    </> : link ? <a href={url} target="_blank" rel="noreferrer">{text} <ArrowUpRight size={20}/></a> : <p dir="auto">{text}</p>}
  </div>
}
