import { readFile, rename, stat, writeFile } from 'node:fs/promises'

export function dailyCache<T>(path: string, fetchData: () => Promise<T>, decode: (text: string) => T,
  encode: (value: T) => string = JSON.stringify) {
  let current: T | undefined
  let refreshAfter = 0
  let loading: Promise<void> | undefined
  let refreshing: Promise<void> | undefined

  async function load() {
    const {mtimeMs} = await stat(path)
    current = decode(await readFile(path, 'utf8'))
    refreshAfter = mtimeMs + 86_400_000
  }

  async function refresh() {
    const value = await fetchData()
    const temp = `${path}.${process.pid}.tmp`
    await writeFile(temp, encode(value))
    await rename(temp, path)
    current = value
    refreshAfter = Date.now() + 86_400_000
  }

  return async () => {
    await (loading ??= load().catch(() => {}))
    if (Date.now() >= refreshAfter) {
      refreshing ??= refresh().catch(() => {
        refreshAfter = Date.now() + 15 * 60_000
      }).finally(() => { refreshing = undefined })
      if (!current) await refreshing
    }
    return current
  }
}
