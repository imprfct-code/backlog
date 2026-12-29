import { existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import express from 'express'
import { createApp } from './app.ts'
import { nodeDatabase } from './database.ts'
import { loadLocalTimes } from './localTimes.ts'

if (existsSync('.env')) process.loadEnvFile()
const development = process.argv.includes('--dev')
const port = Number(process.env.PORT ?? 4317)
const host = process.env.HOST ?? '127.0.0.1'
const origins = process.env.APP_ORIGIN
  ? [new URL(process.env.APP_ORIGIN).origin]
  : [`http://127.0.0.1:${port}`, `http://localhost:${port}`, 'https://backlog.imprfct.dev']

mkdirSync('data', { recursive: true, mode: 0o700 })
const db = new DatabaseSync(process.env.DATABASE_PATH ?? 'data/backlog.sqlite')
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000')
const {app, syncNext} = createApp({
  db: nodeDatabase(db),
  loadTimes: loadLocalTimes,
  origins,
  development,
  trustProxy: process.env.TRUST_PROXY === '1',
})
const server = createServer(app)

async function syncProgress() {
  const next = await syncNext().catch(() => Date.now() + 60_000)
  setTimeout(syncProgress, next - Date.now()).unref()
}
setTimeout(syncProgress, 30_000).unref()

if (development) {
  const { createServer } = await import('vite')
  const vite = await createServer({ server: { middlewareMode: true, ws: { server } } })
  app.use(vite.middlewares)
} else {
  app.use('/assets', express.static('dist/assets', {maxAge: '1y', immutable: true}))
  app.use(express.static('dist', {
    setHeaders(res, path) {
      if (/\.(webp|png|jpg|svg)$/.test(path)) res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400')
    },
  }))
  app.get(['/library', '/wishlist', '/discover', '/tier-list', '/tier-list/:username', '/profile', '/profile/:username', '/statistics', '/year/:id', '/tier/:id'], (_req, res) => res.sendFile('index.html', {root: 'dist'}))
}
server.listen(port, host, () => console.log(`Backlog running on http://${host}:${port}`))
