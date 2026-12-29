import { useEffect, useState } from 'react'
import { psnLanguages, steamCountries, type Regions, type StoreSettings } from '../stores'
import { api } from './api'

const guestKey = 'backlog.guest.store-regions'

function guestRegions(): Regions {
  const saved = JSON.parse(localStorage.getItem(guestKey) ?? 'null')
  return {
    Steam: steamCountries.includes(saved?.Steam) ? saved.Steam : '',
    PSN: Object.hasOwn(psnLanguages, saved?.PSN) ? saved.PSN : '',
  }
}

export function useStoreRegions(owner: string | null | undefined, needed: boolean) {
  const [saved, setSaved] = useState<{owner: string | null, settings: StoreSettings, expires: number}>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setFailed(false)
    if (saved && saved.owner === owner && saved.expires > Date.now()) return
    setSaved(undefined)
    if (!needed || owner === undefined) return
    let active = true
    api<StoreSettings>('/api/store-regions').then(data => {
      if (!active) return
      const settings = owner ? data : { ...data, regions: guestRegions() }
      setSaved({owner, settings, expires: Date.now() + 5 * 60_000})
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [owner, needed, attempt])

  async function save(regions: Regions) {
    if (owner) await api('/api/store-regions', 'PUT', regions)
    else localStorage.setItem(guestKey, JSON.stringify(regions))
    setSaved(current => current && current.owner === owner
      ? {...current, settings: {...current.settings, regions}}
      : current)
  }

  const settings = saved?.owner === owner ? saved?.settings : undefined
  return { settings, failed, save, retry: () => setAttempt(n => n + 1) }
}

export type RegionControl = ReturnType<typeof useStoreRegions>
