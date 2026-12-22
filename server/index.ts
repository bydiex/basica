import { serve } from '@hono/node-server'
import { existsSync } from 'node:fs'
import { createApp } from './app'
import { loadConfig } from './config'
import { openDb } from './db/client'
import { startBackups } from './lib/backup'

const config = loadConfig()
const db = openDb(config.dbFile)
const webDir = config.production && existsSync('dist/web/index.html') ? 'dist/web' : undefined
const server = serve({ fetch: createApp(db, config, webDir).fetch, port: config.port, hostname: '0.0.0.0' }, (i) =>
  console.log(`Básica no ar na porta ${i.port}`))
const stopBackups = startBackups(db, config)

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    stopBackups()
    server.close(() => { db.close(); process.exit(0) })
    setTimeout(() => process.exit(0), 5000).unref()
  })
