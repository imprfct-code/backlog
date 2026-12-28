const catalog = new Map<string, {expires: number, result: Promise<unknown>}>()

async function request<T>(path: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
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
  const cached = catalog.get(path)
  if (cached && cached.expires > Date.now()) return cached.result as Promise<T>
  const result = request<T>(path, method).then(value => {
    if (path.startsWith('/api/game-info') && !(value as {description?: string}).description) catalog.delete(path)
    return value
  }).catch(error => {
    catalog.delete(path)
    throw error
  })
  if (catalog.size >= 64) catalog.delete(catalog.keys().next().value!)
  catalog.set(path, {expires: Date.now() + 300_000, result})
  return result
}
