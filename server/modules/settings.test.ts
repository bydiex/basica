import Database from 'better-sqlite3'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { today } from '../../shared/dates'
import { addUser, testApp } from '../testing'

let t: ReturnType<typeof testApp>
let member: string
beforeEach(() => { t = testApp(); member = addUser(t.db, { email: 'filha@exemplo.test', role: 'member' }).cookie })

it('todos leem, só a dona muda', async () => {
  expect((await t.api('GET', '/settings', undefined, { cookie: member })).body).toMatchObject({ storeName: 'Básica', defaultCommissionBp: 3000 })
  expect((await t.api('PATCH', '/settings', { storeName: 'Outra' }, { cookie: member })).status).toBe(403)
  const r = await t.api('PATCH', '/settings', { storeName: 'Loja da Dona', defaultDueDays: 45 })
  expect(r.body).toEqual({ storeName: 'Loja da Dona', defaultCommissionBp: 3000, defaultDueDays: 45, defaultMinStock: 2 })
  expect((await t.api('GET', '/settings')).body).toEqual(r.body)
  expect(t.db.prepare('SELECT summary FROM activity').pluck().all()).toEqual(['Mudou os ajustes do negócio'])
})

it('recusa valor inválido sem mudar nada', async () => {
  expect((await t.api('PATCH', '/settings', { storeName: 'Nova', defaultDueDays: 0 })).status).toBe(400)
  expect((await t.api('GET', '/settings')).body.storeName).toBe('Básica')
})

it('baixa uma cópia que abre, só para a dona, e apaga o temporário', async () => {
  expect((await t.app.request('/api/backup', { headers: { cookie: member } })).status).toBe(403)
  await t.api('POST', '/people', { name: 'Ana', commissionBp: 0 })
  const leftovers = () => readdirSync(tmpdir()).filter((f) => f.startsWith('basica-copia-')).length
  const before = leftovers()
  const { cookie } = addUser(t.db, { email: 'dona2@exemplo.test' })
  const res = await t.app.request('/api/backup', { headers: { cookie } })
  expect(res.headers.get('content-disposition')).toBe(`attachment; filename="basica-${today()}.db"`)
  const bytes = Buffer.from(await res.arrayBuffer())
  await vi.waitFor(() => expect(leftovers()).toBe(before))
  const canceled = await t.app.request('/api/backup', { headers: { cookie } })
  await canceled.body!.cancel()
  await vi.waitFor(() => expect(leftovers()).toBe(before))
  const dir = mkdtempSync(join(tmpdir(), 'teste-basica-'))
  try {
    writeFileSync(join(dir, 'c.db'), bytes)
    const copy = new Database(join(dir, 'c.db'))
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok')
    expect(copy.prepare('SELECT name FROM people').pluck().all()).toEqual(['Ana'])
    copy.close()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
