import { useEffect, useState, type SubmitEvent } from 'react'
import { CloudDownload } from 'lucide-react'
import { syncIntervalHours, type Game, type SyncStatus } from '../shared'
import { api } from './api'
import { PlatformIcon } from './ui'
import { Connection, sources, type ConnectionProps, type ImportSettings, type Source } from './Connections'
import './account.css'

type Result = { games: Game[], added: number, archived: number, updated: number, skipped: number, sync: SyncStatus }

type Props = ConnectionProps & {
  initialPlatform?: Source
  guest: boolean
  signIn: () => void
  finish: (result: Result, active: boolean) => void
}

export default function ImportDialog({guest, initialPlatform = 'Steam', signIn, finish, games, onDisconnect}: Props) {
  const [platform, setPlatform] = useState<Source>(initialPlatform)
  const [settings, setSettings] = useState<ImportSettings>()
  const [mode, setMode] = useState<'profile' | 'file'>('profile')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const steam = platform === 'Steam'
  const online = settings?.[platform]
  const linked = settings?.profiles?.[platform]
  const fileMode = !online || mode === 'file'

  function loadSettings() {
    setError('')
    api<ImportSettings>('/api/import').then(setSettings).catch(err => setError(err.message))
  }

  useEffect(() => {
    if (!guest) loadSettings()
  }, [guest])

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!settings || busy) return
    setBusy(true)
    setError('')
    const form = event.currentTarget
    const fields = new FormData(form)
    try {
      const payload: Record<string, unknown> = {platform, archive: fields.has('archive')}
      if (fileMode) {
        const file = fields.get('file') as File
        if (file.size > 12_000_000) throw new Error('Choose a file of 12 MB or less.')
        payload.data = JSON.parse(await file.text())
      } else {
        payload.profile = fields.get('profile')
      }
      const result = await api<Result>('/api/import', 'POST', payload)
      finish(result, form.isConnected)
    } catch (err) {
      setError(err instanceof SyntaxError ? 'Choose a valid JSON file.' : (err as Error).message)
      setBusy(false)
    }
  }

  return (
    <form className="stack import-form" onSubmit={submit} aria-busy={busy}>
      <h2 id="dialog-title">Import games</h2>
      {guest ? (
        <>
          <p>Sign in to import games and playtime from Steam or PlayStation.</p>
          <button type="button" className="btn primary" onClick={signIn}>Sign in or create an account</button>
        </>
      ) : (
        <>
          <p className="muted">{settings && !online
            ? `${platform} sync is unavailable. Import a JSON file instead.`
            : `Import games, playtime and ${steam ? 'achievements' : 'trophies'}.`} Your status choices stay the same.</p>
          <div className="pair import-platforms" role="group" aria-label="Import from">
            {sources.map(source => (
              <button key={source} type="button" className="btn" aria-pressed={platform === source} disabled={busy || !settings}
                onClick={() => { setPlatform(source); setMessage(''); setError(''); setMode('profile') }}>
                <span className="service" aria-hidden="true"><PlatformIcon platform={source}/></span> {source === 'PSN' ? 'PlayStation' : source}
              </button>
            ))}
          </div>
          {!settings && !error && <p className="muted" role="status">Loading import options…</p>}
          {settings && <>
            <Connection key={platform} source={platform} profile={linked} sync={settings.sync[platform]} games={games} busy={busy} setBusy={setBusy}
              onDisconnect={(source, removed) => {
                setSettings({...settings, profiles: {...settings.profiles, [platform]: undefined}})
                setMessage(source + ' disconnected. ' + (removed ? 'Imported games deleted.' : 'Your games are still in your library.'))
                onDisconnect(source, removed)
              }}/>
            {message && <p role="status" className="muted">{message}</p>}
            {fileMode ? (
              <label key={platform + '-file'} className="field">JSON file (up to 12 MB)
                <input type="file" name="file" required accept=".json,application/json" disabled={busy}/>
                <span className="muted">{steam ? 'Use a GetOwnedGames export with game names.' :
                  'Use trophyTitles for trophies, titles for playtime, or both in one file.'}</span>
                {linked && <span className="muted">File imports keep your current profile link.</span>}
              </label>
            ) : (
              <label key={platform + (linked ? "-linked" : "-new")} className="field">{steam ? 'Steam profile URL or SteamID64' : 'PSN online ID'}
                <input name="profile" required maxLength={500} disabled={busy} defaultValue={linked} enterKeyHint="go"
                  autoCapitalize="none" autoComplete="off" spellCheck={false} inputMode={steam ? 'url' : 'text'}/>
                <span className="muted">{linked
                  ? 'Import another profile to replace this connection.'
                  : `We’ll link this public profile and sync progress every ${syncIntervalHours} hours.`}</span>
                <span className="muted">{steam ? 'Set Game details to Public. Each sync checks achievements for up to 30 games.' :
                  'We read public games and trophies through an unofficial PSN connection.'}</span>
              </label>
            )}
            <label className="field">
              <span className="row"><input type="checkbox" name="archive" defaultChecked disabled={busy}/>
                Archive rarely played games</span>
              <span className="muted">Applies to new imports with 0–3 hours played and no activity recorded in 90 days.
                Restore them from Archive in your library.</span>
            </label>
            <button type="submit" className="btn primary" disabled={busy}>
              <CloudDownload size={17}/>{busy ? 'Importing…' : fileMode || linked ? 'Import games' : 'Import and link'}
            </button>
            {online && <button className="link" type="button" disabled={busy}
              onClick={() => { setMode(fileMode ? 'profile' : 'file'); setError('') }}>
              {fileMode ? 'Use a public profile instead' : 'Use a JSON file instead'}
            </button>}
          </>}
        </>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      {error && !settings && <button type="button" className="btn" onClick={loadSettings}>Try again</button>}
    </form>
  )
}
