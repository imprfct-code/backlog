import { useEffect, useState, type SubmitEvent } from 'react'
import type { User } from '../shared'
import { api } from './api'
import { sources, type ImportSettings } from './ImportDialog'
import { PlatformIcon } from './ui'

type AccountProps = {
  user: User | null
  openImport: () => void
  onClose: () => void
  onChange: (user: User | null) => void
}

const titles = {
  login: 'Sign in',
  register: 'Create account',
  profile: 'My account',
  password: 'Change password',
  delete: 'Delete account',
}

type Mode = keyof typeof titles

export function AccountDialog({ user, openImport, onClose, onChange }: AccountProps) {
  const [mode, setMode] = useState<Mode>(user ? 'profile' : 'login')
  const [email, setEmail] = useState(user?.email ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [profiles, setProfiles] = useState<ImportSettings['profiles']>()
  const [pending, setPending] = useState<typeof sources[number]>()
  const profile = mode === 'profile'
  const deleting = mode === 'delete'
  const changingEmail = profile && email.trim().toLowerCase() !== user?.email

  useEffect(() => {
    if (!user) return
    api<ImportSettings>('/api/import')
      .then(data => setProfiles(data.profiles))
      .catch(err => setError(err.message))
  }, [user])

  async function disconnect() {
    if (!pending) return
    setBusy(true)
    setError('')
    try {
      await api('/api/import/' + pending, 'DELETE')
      setProfiles({ ...profiles, [pending]: undefined })
      setPending(undefined)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not disconnect this profile.')
    } finally {
      setBusy(false)
    }
  }

  function show(next: Mode) {
    setPending(undefined)
    setError('')
    if (user) setEmail(user.email)
    setMode(next)
  }

  async function request(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: object) {
    setBusy(true)
    setError('')
    try {
      const result = await api<{ user: User | null }>(path, method, body)
      onChange(result.user)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.')
    } finally {
      setBusy(false)
    }
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = Object.fromEntries(new FormData(event.currentTarget))
    if (!user) return request(`/api/${mode}`, 'POST', body)
    return request('/api/account', deleting ? 'DELETE' : 'PATCH', body)
  }

  return (
    <form key={mode} className="stack" onSubmit={submit} aria-busy={busy}>
      <h2 id="dialog-title">{titles[mode]}</h2>
      {!user && <p className="muted">Your personal library is separate from the guest library on this device.</p>}
      {deleting && <p>This permanently deletes your account, games and notes. Enter your password to confirm.</p>}
      {(profile || mode === 'register') && (
        <label className="field">
          Display name
          <input name="name" autoComplete="nickname" defaultValue={user?.name} required maxLength={50} />
        </label>
      )}
      {(!user || profile) && (
        <label className="field">
          Email
          <input type="email" name="email" autoComplete="username" required maxLength={254}
            value={email} onChange={event => setEmail(event.target.value)} />
        </label>
      )}
      {(changingEmail || mode === 'password' || deleting) && (
        <label className="field">
          Current password
          <input type="password" name="currentPassword" autoComplete="current-password" required maxLength={256} />
        </label>
      )}
      {(!user || mode === 'password') && (
        <label className="field">
          {user ? 'New password' : 'Password'}
          <input type="password" name="password" required maxLength={256}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            minLength={mode === 'login' ? 1 : 10} />
          {mode !== 'login' && <span className="muted">At least 10 characters</span>}
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className={deleting ? 'btn danger' : 'btn primary'} disabled={busy}>
        {busy ? 'Please wait…' : profile ? 'Save changes' : titles[mode]}
      </button>
      {!user ? (
        <button type="button" className="link" disabled={busy}
          onClick={() => show(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? 'Create an account' : 'Already have an account? Sign in'}
        </button>
      ) : profile ? (
        <>
          <div className="row">
            <strong>Linked profiles</strong>
            <button type="button" className="link push" disabled={busy} onClick={openImport}>Connect or sync</button>
          </div>
          {profiles && !sources.some(source => profiles[source]) && <p className="muted">No profiles linked yet.</p>}
          {sources.map(source => profiles?.[source] && (
            <div className="field" key={source}>
              <div className="row">
                <PlatformIcon platform={source}/>
                {source === 'PSN' ? 'PlayStation' : source}
                <button type="button" className="link push" disabled={busy} aria-expanded={pending === source}
                  aria-label={pending === source ? 'Cancel' : 'Disconnect ' + source}
                  onClick={() => setPending(pending === source ? undefined : source)}>
                  {pending === source ? 'Cancel' : 'Disconnect'}
                </button>
              </div>
              <p className="muted">{profiles[source]}</p>
              {pending === source && <>
                <p>Disconnect this profile? Your games and progress will stay in your library.</p>
                <button type="button" className="btn danger" disabled={busy} onClick={disconnect}>
                  Disconnect {source}
                </button>
              </>}
            </div>
          ))}
          <button type="button" className="btn" disabled={busy} onClick={() => request('/api/logout', 'POST')}>
            Sign out
          </button>
          <div className="row">
            <button type="button" className="link" disabled={busy} onClick={() => show('password')}>Change password</button>
            <button type="button" className="link" disabled={busy} onClick={() => show('delete')}>Delete account</button>
          </div>
        </>
      ) : (
        <button type="button" className="btn" disabled={busy} onClick={() => show('profile')}>Cancel</button>
      )}
    </form>
  )
}
