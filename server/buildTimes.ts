import { mkdir, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { fetchTitles, indexTimes } from './localTimes.ts'
import { fetchRecentTimes } from './recentTimes.ts'

const [titles, recent] = await Promise.all([fetchTitles(), fetchRecentTimes()])
const index = indexTimes(titles, recent)
const releases = recent.discovery.filter(game => game.release).length
const historical = [...titles.values()].filter(entries => entries.some(entry => entry.times)).length
const estimates = Object.keys(recent.times).length
console.log('Catalog counts', {historical, estimates, tags: recent.tags.rows.length, games: recent.discovery.length, releases})
// Do not publish a partial snapshot when a provider changes its format or goes offline.
if (!index?.tags || historical < 45_000 || estimates < 40_000 || recent.tags.rows.length < 300_000 ||
    recent.discovery.length - releases < 800 || releases < 20) {
  throw new Error('Incomplete catalog. Keeping the previous release.')
}

const directory = '.tmp/worker-assets/_times'
await mkdir(directory, { recursive: true })
await writeFile(directory + '/index.bin', gzipSync(JSON.stringify(index.times)))
await writeFile(directory + '/pending.bin', gzipSync(JSON.stringify(index.pending)))
await writeFile(directory + '/discovery.bin', gzipSync(JSON.stringify(recent.discovery)))
const {names, rows} = index.tags
await writeFile(directory + '/tags.bin', gzipSync(JSON.stringify(names) + '\n' + rows.join('\n')))
