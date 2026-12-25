import { useEffect, useState, type SubmitEvent } from 'react'
import type { User } from '../shared'
import { AvatarPicker } from './Avatar'
import { api } from './api'
import { Connection, sources, type ConnectionProps, type ImportSettings } from './Connections'

type AccountProps = ConnectionProps & {
  user: User | null
  openImport: () => void
  quickStart: () => void
  onAvatar: (avatar: string | null) => void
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

export function AccountDialog({ games, onDisconnect, user, openImport, quickStart, onAvatar, onChange }: AccountProps) {
  const [mode, setMode] = useState<Mode>(user ? 'profile' : 'login')
  const [username, setUsername] = useState(user?.username ?? '')
  const [name, setName] = useState(user?.name ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [profiles, setProfiles] = useState<ImportSettings['profiles']>()
  const [message, setMessage] = useState('')
  const profile = mode === 'profile'
  const deleting = mode === 'delete'
  const changed = name.trim() !== user?.name || username !== user?.username || email.trim().toLowerCase() !== user?.email
  const changingEmail = profile && email.trim().toLowerCase() !== user?.email

  useEffect(() => {
    if (!user) return
    api<ImportSettings>('/api/import')
      .then(data => setProfiles(data.profiles))
      .catch(err => setError(err.message))
  }, [user?.id])

  function show(next: Mode) {
    setMessage('')
    setError('')
    if (user) {
      setName(user.name)
      setUsername(user.username)
      setEmail(user.email)
    }
    setMode(next)
  }

  async function request(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: object) {
    setBusy(true)
    setError('')
    try {
      const result = await api<{ user: User | null }>(path, method, body)
      onChange(result.user)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.')
    } finally {
      setBusy(false)
    }
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (profile && !changed) return
    const body = Object.fromEntries(new FormData(event.currentTarget))
    if (!user) return request(`/api/${mode}`, 'POST', body)
    return request('/api/account', deleting ? 'DELETE' : 'PATCH', body)
  }

  return (
    <form key={mode} className="stack" onSubmit={submit} aria-busy={busy}>
      <div className="row">
        <h2 id="dialog-title">{titles[mode]}</h2>
        {profile && <button type="button" className="link" onClick={quickStart}>Quick start</button>}
      </div>
      {profile && user && <>
        <AvatarPicker user={user} games={games.filter(game => !game.hidden)} profiles={profiles} openImport={openImport} onAvatar={onAvatar}/>
        <div className="row">
          <strong>Connections</strong>
          <button type="button" className="link push" disabled={busy} onClick={openImport}>Connect or sync</button>
        </div>
        {message && <p role="status" className="muted">{message}</p>}
        {profiles && !sources.some(source => profiles[source]) && !games.some(game => game.externalId && !game.detached) &&
          <p className="muted">No profiles linked yet.</p>}
        {profiles && sources.map(source => (
          <Connection key={source} source={source} profile={profiles[source]} games={games}
            busy={busy} setBusy={setBusy} onDisconnect={(_, removed) => {
              setProfiles({...profiles, [source]: undefined})
              setMessage(source + ' disconnected. ' + (removed ? 'Imported games deleted.' : 'Your games are still in your library.'))
              onDisconnect(source, removed)
            }}/>
        ))}
      </>}
      {!user && <p className="muted">Your personal library is separate from the guest library on this device.</p>}
      {deleting && <p>This permanently deletes your account, games and notes. Enter your password to confirm.</p>}
      {(profile || mode === 'register') && (
        <label className="field">
          Display name
          <input name="name" autoComplete="nickname" value={name} onChange={event => setName(event.target.value)} required maxLength={50} />
        </label>
      )}
      {profile && <label className="field">Public username
        <input name="username" autoComplete="off" autoCapitalize="none" spellCheck={false}
          required minLength={3} maxLength={30} pattern="[a-z0-9_\-]{3,30}"
          title="Use 3 to 30 letters, numbers, underscores or hyphens"
          value={username} onChange={event => setUsername(event.target.value.toLowerCase())}/>
        <span className="muted">Tier list address /tier-list/{username}</span>
      </label>}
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
      {(!profile || changed) && <button type="submit" className={deleting ? 'btn danger' : 'btn primary'} disabled={busy}>
        {busy ? 'Please wait…' : profile ? 'Save changes' : titles[mode]}
      </button>}
      {!user ? (
        <button type="button" className="link" disabled={busy}
          onClick={() => show(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? 'Create an account' : 'Already have an account? Sign in'}
        </button>
      ) : profile ? (
        <>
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
