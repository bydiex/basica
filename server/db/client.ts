import Database from 'better-sqlite3'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { migrations } from './schema'

export type DB = Database.Database

export function openDb(file: string): DB {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  migrate(db, file)
  return db
}

function migrate(db: DB, file: string) {
  db.exec('CREATE TABLE IF NOT EXISTS migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT')
  const done = new Set(db.prepare('SELECT id FROM migrations').pluck().all() as number[])
  const next = migrations.find((m) => !done.has(m.id))
  // Antes de mudar um banco que já tem dados, guarda como ele estava. A rotina diária não apaga esta cópia.
  if (next && done.size > 0 && file !== ':memory:') {
    const copy = join(dirname(file), 'backups', `basica-antes-da-mudanca-${next.id}.db`)
    mkdirSync(dirname(copy), { recursive: true })
    if (!existsSync(copy)) db.prepare('VACUUM INTO ?').run(copy)
  }
  for (const m of migrations) {
    if (done.has(m.id)) continue
    db.transaction(() => {
      db.exec(m.sql)
      db.prepare('INSERT INTO migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, new Date().toISOString())
    })()
  }
}
