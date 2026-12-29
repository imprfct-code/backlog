import { Skeleton } from './Skeleton'
import { useEffect, useId, useState, type SubmitEvent } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import type { User } from '../shared'
import { AvatarPicker } from './Avatar'
import { api } from './api'
import { Connection, sources, type ConnectionProps, type ImportSettings } from './Connections'
import { StoreRegions } from './StoreRegions'
import type { RegionControl } from './useStoreRegions'
import './account.css'

type AccountProps = ConnectionProps & {
  user: User | null
  regions: RegionControl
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

function PasswordField({mode, current}: {mode: Mode, current?: boolean}) {
  const [visible, setVisible] = useState(false)
  const id = useId()
  const label = current ? 'Current password' : mode === 'password' ? 'New password' : 'Password'
  const create = !current && mode !== 'login'
  return (
    <div className="field">
      <div className="row password-label">
        <label htmlFor={id}>{label}</label>
        {create && <span className="muted" id={id + '-hint'}>10+ characters</span>}
      </div>
      <div className="password-entry">
        <input id={id} type={visible ? 'text' : 'password'} name={current ? 'currentPassword' : 'password'}
          autoComplete={create ? 'new-password' : 'current-password'} enterKeyHint={current && mode === 'password' ? 'next' : 'go'}
          autoCapitalize="none" spellCheck={false} autoCorrect="off" required minLength={create ? 10 : 1}
          maxLength={256} aria-describedby={create ? id + '-hint' : undefined}/>
        <button type="button" className="icon-btn" aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onPointerDown={event => event.preventDefault()} onClick={() => setVisible(!visible)}>
          {visible ? <EyeOff size={17}/> : <Eye size={17}/>}
        </button>
      </div>
    </div>
  )
}

export default function AccountDialog({ games, onDisconnect, user, regions, openImport, quickStart, onAvatar, onChange }: AccountProps) {
  const [mode, setMode] = useState<Mode>(user ? 'profile' : 'login')
  const [username, setUsername] = useState(user?.username ?? '')
  const [name, setName] = useState(user?.name ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [settings, setSettings] = useState<ImportSettings>()
  const [editingRegions, setEditingRegions] = useState(false)
  const profiles = settings?.profiles
  const [message, setMessage] = useState('')
  const profile = mode === 'profile'
  const deleting = mode === 'delete'
  const changed = name.trim() !== user?.name || username !== user?.username || email.trim().toLowerCase() !== user?.email
  const changingEmail = profile && email.trim().toLowerCase() !== user?.email

  useEffect(() => {
    if (!user) return
    api<ImportSettings>('/api/import')
      .then(setSettings)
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
    if (busy || (profile && !changed)) return
    const body = Object.fromEntries(new FormData(event.currentTarget))
    if (!user) return request(`/api/${mode}`, 'POST', body)
    return request('/api/account', deleting ? 'DELETE' : 'PATCH', body)
  }

  if (editingRegions) return <StoreRegions control={regions} close={() => setEditingRegions(false)}/>

  return (
    <form key={mode} className="stack account-form" data-mode={mode} onSubmit={submit} aria-busy={busy}>
      <div className="row account-heading">
        <h2 id="dialog-title">{titles[mode]}</h2>
        {profile && <button type="button" className="link push" disabled={busy} onClick={quickStart}>Quick start</button>}
      </div>
      {profile && user && <>
        <div className="row">
          <AvatarPicker user={user} games={games.filter(game => !game.hidden)} profiles={profiles} openImport={openImport} onAvatar={onAvatar}/>
          <a className="link push" href={'/profile/' + user.username}>View profile</a>
        </div>
        <div className="row">
          <strong>Connections</strong>
          <button type="button" className="link push" disabled={busy} onClick={openImport}>Connect or import</button>
        </div>
        {message && <p role="status" className="muted">{message}</p>}
        {!settings && !error && <Skeleton view="lines"/>}
        {settings && sources.map(source => (
          <Connection key={source} source={source} profile={settings.profiles[source]} sync={settings.sync[source]} games={games}
            busy={busy} setBusy={setBusy} onDisconnect={(_, removed) => {
              setSettings({...settings, profiles: {...profiles, [source]: undefined}})
              setMessage(source + ' disconnected. ' + (removed ? 'Imported games deleted.' : 'Your games are still in your library.'))
              onDisconnect(source, removed)
            }}/>
        ))}
        <div className="row">
          <strong>Wishlist</strong>
          <button type="button" className="link push" disabled={busy} onClick={() => setEditingRegions(true)}>Store regions</button>
        </div>
      </>}
      {!user && <p className="muted">Guest games stay on this device, separate from your account.</p>}
      {deleting && <p>This permanently deletes your account, games and notes. Enter your password to confirm.</p>}
      {(profile || mode === 'register') && (
        <label className="field">
          Display name
          <input name="name" autoComplete="nickname" enterKeyHint="next" value={name} onChange={event => setName(event.target.value)} required maxLength={50} />
        </label>
      )}
      {profile && <label className="field">Public username
        <input name="username" autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="next"
          required minLength={3} maxLength={30} pattern="[a-z0-9_\-]{3,30}"
          title="Use 3 to 30 letters, numbers, underscores or hyphens"
          value={username} onChange={event => setUsername(event.target.value.toLowerCase())}/>
        <span className="muted">Tier list link /tier-list/{username}</span>
      </label>}
      {(!user || profile) && (
        <label className="field">
          Email
          <input type="email" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254}
            enterKeyHint={!profile || changingEmail ? 'next' : 'done'}
            value={email} onChange={event => setEmail(event.target.value)} />
        </label>
      )}
      {(changingEmail || mode === 'password' || deleting) && <PasswordField mode={mode} current/>}
      {(!user || mode === 'password') && <PasswordField mode={mode}/>}
      {error && <p className="error" role="alert">{error}</p>}
      {(!profile || changed) && <button type="submit" className={deleting ? 'btn danger' : 'btn primary'} disabled={busy}>
        {busy ? 'Please wait…' : profile ? 'Save changes' : titles[mode]}
      </button>}
      {!user ? (
        <button type="button" className="link" disabled={busy}
          onClick={() => show(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? 'Create an account' : 'Sign in instead'}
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
