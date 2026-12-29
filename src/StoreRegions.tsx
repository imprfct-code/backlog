import { useState } from 'react'
import { sources } from '../shared'
import { psnLanguages, steamCountries, storeRegions, type Regions } from '../stores'
import { Dropdown } from './Dropdown'
import { PlatformIcon } from './ui'
import type { RegionControl } from './useStoreRegions'

const names = new Intl.DisplayNames('en', { type: 'region' })
const countryName = (code: string) => names.of(code) ?? code
function countries(codes: string[]) {
  return codes.map(value => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label))
}
const options = { Steam: countries(steamCountries), PSN: countries(Object.keys(psnLanguages)) }

export function StoreRegions({control, close}: {control: RegionControl, close: () => void}) {
  const { settings, failed, retry, save } = control
  const [draft, setDraft] = useState<Regions>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const regions = draft ?? settings?.regions
  const country = settings?.country ?? null
  const defaults = storeRegions({ country, regions: { Steam: '', PSN: '' } })

  async function submit() {
    if (!draft || busy) return
    setBusy(true)
    setError(false)
    try {
      await save(draft)
      close()
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  return <div className="stack">
    <h2 id="dialog-title">Store regions</h2>
    {failed ? <p className="error" role="alert">Could not load regions. <button className="link" onClick={retry}>Try again</button></p>
      : !regions ? <p className="muted" role="status">Loading regions…</p> : <>
        <p className="muted">Automatic uses your IP address to find your country.
          {!country ? ' We could not detect your country, so both stores default to the United States.'
            : !psnLanguages[country] && ' PSN has no local store for ' + countryName(country) + ', so it defaults to the United States.'}</p>
        {sources.map(store => <div key={store} className="field">
          <span className="row"><PlatformIcon platform={store}/>{store}</span>
          <Dropdown label={store + ' region'} disabled={busy} value={regions[store]}
            options={[{ value: '', label: 'Automatic (' + countryName(defaults[store]) + ')' }, ...options[store]]}
            onChange={value => setDraft({ ...regions, [store]: value })}/>
        </div>)}
        {error && <p className="error" role="alert">Could not save store regions. Try again.</p>}
        <div className="row">
          <button className="btn" disabled={busy} onClick={close}>Cancel</button>
          <button className="btn primary push" disabled={busy || !draft} onClick={submit}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </>}
  </div>
}
