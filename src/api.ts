import { requestCache } from '../cache'

const catalog = requestCache<{description?: string, games?: unknown[]}>(64, 300_000,
  result => !!(result.description || result.games?.length))

async function request<T>(path: string, method: string, body?: unknown, credentials: RequestCredentials = 'same-origin'): Promise<T> {
  const response = await fetch(path, {
    method, credentials,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (response.status === 204) return undefined as T
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Could not complete your request.')
  return result
}

export function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  if (method !== 'GET' || !/^\/api\/(game-info|search)\?/.test(path)) return request(path, method, body)
  return catalog.load(path, () => request(path, method, undefined, 'omit')) as Promise<T>
}
