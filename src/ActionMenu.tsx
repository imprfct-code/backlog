import { useContext, type ReactNode, type Ref } from 'react'
import { Menu } from '@base-ui/react/menu'
import { DialogContainer } from './ui'
import './action-menu.css'

type Action = {
  label: string
  ariaLabel?: string
  hint?: string
  icon?: ReactNode
} & ({onClick: () => void, danger?: boolean, disabled?: boolean} | {href: string})

type Props = {
  label: string
  items: (Action | false | null | undefined)[]
  className?: string
  children?: ReactNode
  disabled?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function ActionMenu({label, items, className = '', children, disabled, ref}: Props) {
  const dialog = useContext(DialogContainer)
  if (!items.some(Boolean)) return null

  return <Menu.Root modal={false}>
    <Menu.Trigger type="button" ref={ref} className={'action-trigger ' + className}
      aria-label={label} title={label} disabled={disabled}>
      {children ?? <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
        <path d="M0 7h4v4H0zM7 7h4v4H7zM14 7h4v4h-4z"/>
      </svg>}
    </Menu.Trigger>
    <Menu.Portal container={dialog}>
      <Menu.Positioner className="action-position" align="end" sideOffset={6} collisionPadding={10} positionMethod="fixed">
        <Menu.Popup className="action-menu">
          {items.map(item => {
            if (!item) return null
            const content = <>{item.icon}{item.label}{item.hint && <small>{item.hint}</small>}</>
            return 'href' in item
              ? <Menu.LinkItem key={item.label} href={item.href} target="_blank" rel="noopener noreferrer"
                  aria-label={item.ariaLabel}>{content}</Menu.LinkItem>
              : <Menu.Item key={item.label} aria-label={item.ariaLabel} disabled={item.disabled}
                  data-danger={item.danger || undefined} onClick={item.onClick}>{content}</Menu.Item>
          })}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>
}
