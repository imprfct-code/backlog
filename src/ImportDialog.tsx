import { useEffect, useState, type SubmitEvent } from 'react'
import { CloudDownload } from 'lucide-react'
import type { Game } from '../shared'
import { api } from './api'
import { PlatformIcon } from './ui'

type Source = 'Steam' | 'PSN'
type Result = { games: Game[], added: number, updated: number }

type Props = {
  guest: boolean
  signIn: () => void
  finish: (result: Result) => void
}

export function ImportDialog({guest, signIn, finish}: Props) {
  const [platform, setPlatform] = useState<Source>('Steam')
  const [enabled, setEnabled] = useState<Record<Source, boolean>>()
  const [mode, setMode] = useState<'profile' | 'file'>('profile')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const steam = platform === 'Steam'
  const online = enabled?.[platform]
  const fileMode = !online || mode === 'file'

  useEffect(() => {
    if (!guest) api<Record<Source, boolean>>('/api/import').then(setEnabled).catch(err => setError(err.message))
  }, [guest])

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const fields = new FormData(event.currentTarget)
    try {
      const payload: Record<string, unknown> = {platform}
      if (fileMode) {
        const file = fields.get('file') as File
        if (file.size > 12_000_000) throw new Error('Choose a file smaller than 12 MB.')
        payload.data = JSON.parse(await file.text())
      } else {
        payload.profile = fields.get('profile')
      }
      finish(await api<Result>('/api/import', 'POST', payload))
    } catch (err) {
      setError(err instanceof SyntaxError ? 'Choose a valid JSON file.' : (err as Error).message)
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <h2 id="dialog-title">Import games</h2>
      <p className="muted">Bring games, playtime and achievements or trophies into your library. Repeat imports update automatic statuses and keep your manual choices.</p>
      {guest ? (
        <>
          <p>Sign in to import games from Steam or PlayStation into your personal library.</p>
          <button type="button" className="btn primary" onClick={signIn}>Sign in or create account</button>
        </>
      ) : (
        <>
          <div className="pair">
            {(['Steam', 'PSN'] as const).map(source => (
              <button key={source} type="button" className="btn" aria-pressed={platform === source} disabled={busy}
                onClick={() => { setPlatform(source); setError(''); setMode('profile') }}>
                <span className="service" aria-hidden="true"><PlatformIcon platform={source}/></span> {source === 'PSN' ? 'PlayStation' : source}
              </button>
            ))}
          </div>
          {enabled && <>
            {online ? <div className="row">
              <button className="link" type="button" disabled={busy} onClick={() => setMode(fileMode ? 'profile' : 'file')}>
                {fileMode ? 'Use a public profile' : 'Use a JSON file instead'}
              </button>
            </div> : <p className="muted">Online sync needs {steam ? 'a Steam API key' : 'a PSN service account'} on this server. You can import a JSON file now.</p>}
            {fileMode ? (
              <label key={platform} className="field">JSON file
                <input type="file" name="file" required accept=".json,application/json" disabled={busy}/>
                <span className="muted">{steam ? 'Use a GetOwnedGames response with game names included.' :
                  'Use PSN trophyTitles or titles. Combine both in one file to match playtime to trophies.'}</span>
              </label>
            ) : (
              <label key={platform} className="field">{steam ? 'Steam profile URL or SteamID64' : 'PSN online ID'}
                <input name="profile" required maxLength={500} disabled={busy} />
                <span className="muted">{steam ? 'Set Game details to Public. Each sync checks achievements for up to 30 games.' :
                  'We check public play history and trophies through an unofficial PSN integration.'}</span>
              </label>
            )}
            <button type="submit" className="btn primary" disabled={busy}><CloudDownload size={17}/>{busy ? 'Importing…' : 'Import games'}</button>
          </>}
        </>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </form>
  )
}
