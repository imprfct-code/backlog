export function requestCache<T>(capacity: number, ttlMs: number, keep: (result: T) => boolean = () => true) {
  const entries = new Map<string, {promise: Promise<T>, expires: number}>()

  function get(key: string) {
    const entry = entries.get(key)
    if (!entry) return
    if (entry.expires > Date.now()) return entry.promise
    entries.delete(key)
  }

  function load(key: string, fetchValue: () => Promise<T>) {
    const cached = get(key)
    if (cached) return cached
    const promise = fetchValue()
    if (entries.size >= capacity) entries.delete(entries.keys().next().value!)
    entries.set(key, {promise, expires: Date.now() + ttlMs})

    function discard() {
      if (entries.get(key)?.promise === promise) entries.delete(key)
    }
    promise.then(value => { if (!keep(value)) discard() }, discard)
    return promise
  }

  return {get, load}
}
