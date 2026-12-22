import Database from 'better-sqlite3'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { openDb } from './client'
import { migrations } from './schema'

const dir = mkdtempSync(join(tmpdir(), 'basica-teste-'))
const extra = { id: 9999, name: 'teste', sql: 'DELETE FROM settings' }
afterEach(() => { const i = migrations.indexOf(extra); if (i >= 0) migrations.splice(i, 1); rmSync(dir, { recursive: true, force: true }) })

it('guarda o banco como estava antes de aplicar uma mudança', () => {
  const file = join(dir, 'basica.db')
  const copy = join(dir, 'backups', 'basica-antes-da-mudanca-9999.db')
  const first = openDb(file)
  first.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('teste', 'valor')
  first.close()
  expect(existsSync(join(dir, 'backups'))).toBe(false)

  migrations.push(extra)
  const second = openDb(file)
  expect(second.prepare('SELECT count(*) FROM settings').pluck().get()).toBe(0)
  second.close()

  const saved = new Database(copy, { readonly: true })
  expect(saved.prepare('SELECT value FROM settings WHERE key = ?').pluck().get('teste')).toBe('valor')
  saved.close()
})
