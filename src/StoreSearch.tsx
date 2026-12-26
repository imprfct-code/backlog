import type { Wish } from '../wishlist'
import { api } from './api'
import { sources, type Source } from './Connections'
import { PlatformIcon } from './ui'

export async function searchStore(term: string, platform: Source) {
  const query = new URLSearchParams({ q: term, platform })
  const { games } = await api<{ games: Wish[] }>('/api/search?' + query)
  return games
}

type Props = {
  value: Source
  onChange: (platform: Source) => void
  disabled?: boolean
}

export function StorePicker({value, onChange, disabled}: Props) {
  return <div className="store-picker" role="group" aria-label="Search store">
    {sources.map(source => (
      <button key={source} type="button" aria-pressed={value === source} disabled={disabled}
        title={source === 'PSN' ? 'PlayStation Store' : 'Steam'} onClick={() => onChange(source)}>
        <span aria-hidden="true"><PlatformIcon platform={source}/></span>{source}
      </button>
    ))}
  </div>
}
