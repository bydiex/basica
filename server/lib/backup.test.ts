import Database from 'better-sqlite3'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { testApp } from '../testing'
import { dailyRoutine, startBackups } from './backup'

let t: ReturnType<typeof testApp>
let dataDir: string
const now = new Date('2026-12-22T15:00:00Z')
const at = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString()
beforeEach(() => { t = testApp(); dataDir = mkdtempSync(join(tmpdir(), 'teste-copias-')) })
afterEach(() => { vi.restoreAllMocks(); rmSync(dataDir, { recursive: true, force: true }) })
const files = () => readdirSync(join(dataDir, 'backups')).sort()

it('grava a cópia do dia no fuso de Minas e ela abre', async () => {
  await t.api('POST', '/people', { name: 'Ana', commissionBp: 0 })
  await dailyRoutine(t.db, dataDir, new Date('2026-12-23T02:00:00Z'))
  await dailyRoutine(t.db, dataDir, now)
  expect(files()).toEqual(['basica-2026-12-22.db'])
  const copy = new Database(join(dataDir, 'backups', 'basica-2026-12-22.db'), { readonly: true })
  expect(copy.prepare('SELECT name FROM people').pluck().all()).toEqual(['Ana'])
  copy.close()
})

it('mantém as 14 mais novas e não mexe em outros arquivos', async () => {
  mkdirSync(join(dataDir, 'backups'))
  for (let d = 1; d <= 20; d++) writeFileSync(join(dataDir, 'backups', `basica-2026-11-${String(d).padStart(2, '0')}.db`), '')
  writeFileSync(join(dataDir, 'backups', 'anotacoes.txt'), '')
  await dailyRoutine(t.db, dataDir, now)
  const copies = files().filter((f) => f.endsWith('.db'))
  expect(copies).toHaveLength(14)
  expect(copies[0]).toBe('basica-2026-11-08.db')
  expect(copies.at(-1)).toBe('basica-2026-12-22.db')
  expect(files()).toContain('anotacoes.txt')
})

it('limpa o que venceu e as fotos sem uso há mais de um dia', async () => {
  const { db, userId } = t
  const photo = db.prepare("INSERT INTO photos (id, mime, bytes, created_at) VALUES (?, 'image/png', x'00', ?)")
  photo.run('usada', at(-100)); photo.run('antiga', at(-25)); photo.run('nova', at(-23))
  db.prepare("INSERT INTO products (name, price_cents, photo_id, archived_at, created_at, updated_at) VALUES ('Lily', 1, 'usada', ?, ?, ?)").run(at(-1), at(-1), at(-1))
  db.prepare("INSERT INTO request_keys (key, user_id, route, response, created_at) VALUES ('velha', 1, 'x', '1', ?), ('nova', 1, 'x', '1', ?)").run(at(-24 * 8), at(-24 * 6))
  db.prepare('DELETE FROM sessions').run()
  const session = db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)')
  session.run('vencida', userId, at(-9), at(-9), at(-1)); session.run('valida', userId, at(-9), at(-9), at(1))
  const login = db.prepare("INSERT INTO desktop_logins (ticket_hash, challenge, code, created_at, expires_at) VALUES (?, 'c', '1', ?, ?)")
  login.run('vencido', at(-9), at(-1)); login.run('valido', at(-9), at(1))
  await dailyRoutine(db, dataDir, now)
  const all = (sql: string) => db.prepare(sql).pluck().all()
  expect(all('SELECT id FROM photos ORDER BY id')).toEqual(['nova', 'usada'])
  expect(all('SELECT key FROM request_keys')).toEqual(['nova'])
  expect(all('SELECT token_hash FROM sessions')).toEqual(['valida'])
  expect(all('SELECT ticket_hash FROM desktop_logins')).toEqual(['valido'])
})

it('se a cópia falhar, avisa no console, segue com a limpeza e não derruba nada', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  writeFileSync(join(dataDir, 'backups'), 'ocupado')
  t.db.prepare("INSERT INTO request_keys (key, user_id, route, response, created_at) VALUES ('velha', 1, 'x', '1', ?)").run(at(-24 * 8))
  await dailyRoutine(t.db, dataDir, now)
  expect(error).toHaveBeenCalledOnce()
  expect(t.db.prepare('SELECT COUNT(*) FROM request_keys').pluck().get()).toBe(0)
})

it('roda na subida, e não roda com o banco em memória', async () => {
  startBackups(t.db, { ...t.config, dataDir, dbFile: ':memory:' })()
  await new Promise((r) => setTimeout(r, 50))
  expect(existsSync(join(dataDir, 'backups'))).toBe(false)
  const stop = startBackups(t.db, { ...t.config, dataDir })
  await vi.waitFor(() => expect(files()).toHaveLength(1))
  await vi.waitFor(() => expect(files()[0]).toMatch(/\.db$/))
  stop()
})
