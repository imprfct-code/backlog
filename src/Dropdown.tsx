import { useContext, type ReactNode } from 'react'
import { Select } from '@base-ui/react/select'
import { WandSparkles } from 'lucide-react'
import { automaticStatus, platforms, statuses, type Game, type Platform } from '../shared'
import { PixelIcon } from './PixelIcon'
import { DialogContainer, GameStatus, PlatformIcon } from './ui'
import './dropdown.css'

type Option = {
  value: string
  label: string
  icon?: ReactNode
  hint?: string
}

type Props = {
  label: string
  name?: string
  className?: string
  disabled?: boolean
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
  children?: ReactNode
}

export function Dropdown({label, className = '', options, onChange, children, ...props}: Props & {options: Option[]}) {
  const dialog = useContext(DialogContainer)
  return (
    <Select.Root<string> {...props} items={options} modal={false}
      onValueChange={value => { if (value !== null) onChange?.(value) }}>
      <Select.Trigger className={'dropdown ' + className} aria-label={label}>
        {children ?? <Select.Value className="dropdown-value">{(value: string) => {
          const option = options.find(item => item.value === value)
          return <>{option?.icon}<span>{option?.label}</span></>
        }}</Select.Value>}
        <PixelIcon className="dropdown-arrow" name="down"/>
      </Select.Trigger>
      <Select.Portal container={dialog}>
        <Select.Positioner className="dropdown-position" alignItemWithTrigger={false}
          align="start" sideOffset={5} collisionPadding={10} positionMethod="fixed">
          <Select.Popup className="dropdown-menu" data-trigger={className || undefined}>
            <Select.List className="dropdown-list">
              {options.map(({value, label, icon, hint}) => (
                <Select.Item key={value} value={value} className="dropdown-option">
                  {icon}<Select.ItemText>{label}</Select.ItemText>
                  {hint && <small>{hint}</small>}
                  <Select.ItemIndicator className="dropdown-check"><PixelIcon name="check"/></Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  )
}

export function PlatformSelect({choices, ...props}: Props & {choices?: Platform[]}) {
  const options: Option[] = (choices ?? platforms).map(platform => ({
    value: platform,
    label: platform,
    icon: <span className="platform" aria-hidden="true"><PlatformIcon platform={platform}/></span>,
  }))
  if (choices) options.unshift({value: '', label: 'All platforms'})
  return <Dropdown {...props} options={options}/>
}

export function StatusSelect({game, ...props}: Props & {game?: Game}) {
  const options: Option[] = statuses.map(status => ({
    value: status,
    label: status,
    icon: <GameStatus status={status} iconOnly/>,
  }))
  options.push({
    value: 'auto',
    label: 'Automatic',
    icon: <WandSparkles size={14}/>,
    hint: game && automaticStatus(game),
  })
  return <Dropdown {...props} options={options}/>
}
