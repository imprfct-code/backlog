import { mkdir, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { fetchTitles, indexTimes } from './localTimes.ts'
import { fetchRecentTimes } from './recentTimes.ts'

const [titles, recent] = await Promise.all([
  fetchTitles().catch(() => {
    console.warn('Historical game times unavailable')
    return undefined
  }),
  fetchRecentTimes().catch(() => {
    console.warn('Recent game times unavailable')
    return undefined
  }),
])
const index = indexTimes(titles, recent)
if (!index) throw new Error('Could not build game times from either source')

const directory = '.tmp/worker-assets/_times'
await mkdir(directory, { recursive: true })
await writeFile(directory + '/index.bin', gzipSync(JSON.stringify(index.times)))
await writeFile(directory + '/discovery.bin', gzipSync(JSON.stringify(index.discovery ?? [])))
if (index.tags) {
  const {names, rows} = index.tags
  await writeFile(directory + '/tags.bin', gzipSync(JSON.stringify(names) + '\n' + rows.join('\n')))
}
