import { expect, it } from 'vitest'
import { slowSend } from '../auth/testing'
import { addUser, testApp } from '../testing'

const lily = { name: 'Lily', priceCents: 100 }
const key = { 'idempotency-key': 'toque-1' }

it('quem perde o acesso no meio do envio não grava, nem recebe a resposta guardada', async () => {
  const { app, db, api } = testApp()
  const ana = addUser(db, { name: 'Ana', email: 'ana@exemplo.test', role: 'member' })
  expect((await api('POST', '/products', lily, { ...key, cookie: ana.cookie })).status).toBe(200)
  for (const headers of [{}, { 'idempotency-key': 'toque-2' }, key]) {
    db.exec('UPDATE users SET active = 1')
    const { status, body } = await slowSend(app, {
      cookie: ana.cookie, path: '/products', body: lily, headers,
      meanwhile: () => { db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(ana.id) },
    })
    expect(status).toBe(401)
    expect(body.error.code).toBe('signed_out')
  }
  expect(db.prepare('SELECT COUNT(*) FROM products').pluck().get()).toBe(1)
})

it('deixar de ser responsável no meio do envio só barra o que é de responsável', async () => {
  const { app, db } = testApp()
  const ana = addUser(db, { name: 'Ana', email: 'ana@exemplo.test' })
  const demoted = (method: string, path: string, body: unknown) => {
    db.exec(`UPDATE users SET role = 'owner'`)
    return slowSend(app, { cookie: ana.cookie, method, path, body, meanwhile: () => { db.prepare(`UPDATE users SET role = 'member' WHERE id = ?`).run(ana.id) } })
  }
  const settings = db.prepare('SELECT * FROM settings').all()
  expect((await demoted('PATCH', '/settings', { storeName: 'Outra' })).body.error.code).toBe('owner_only')
  expect(db.prepare('SELECT * FROM settings').all()).toEqual(settings)
  expect((await demoted('POST', '/products', lily)).status).toBe(200)
})

it('repetir a chave com os mesmos dados devolve a primeira resposta; com outros, recusa e não grava', async () => {
  const { db, api } = testApp()
  const first = await api('POST', '/products', lily, key)
  expect(first.status).toBe(200)
  expect(await api('POST', '/products', lily, key)).toEqual(first)
  const other = await api('POST', '/products', { ...lily, priceCents: 200 }, key)
  expect(other.status).toBe(409)
  expect(other.body.error).toMatchObject({ code: 'key_reused', message: expect.stringMatching(/tente de novo/) })
  expect(db.prepare('SELECT price_cents FROM products').pluck().all()).toEqual([100])
  expect((await api('POST', '/products', { ...lily, priceCents: 200 }, { 'idempotency-key': 'toque-2' })).status).toBe(200)
})

it('a chave também distingue fotos, que não chegam em JSON, e pedidos sem corpo', async () => {
  const { app, db, api, userId } = testApp()
  const { cookie } = addUser(db, { name: 'Ana', email: 'ana@exemplo.test' })
  const photo = async (last: number) => {
    const res = await app.request('/api/photos', { method: 'POST', headers: { cookie, ...key }, body: new Uint8Array([0xff, 0xd8, 0xff, last]) })
    return { status: res.status, body: await res.json() }
  }
  const first = await photo(1)
  expect(first.status).toBe(200)
  expect(await photo(1)).toEqual(first)
  expect((await photo(2)).status).toBe(409)
  expect(db.prepare('SELECT COUNT(*) FROM photos').pluck().get()).toBe(1)

  const { id } = (await api('POST', '/products', lily)).body
  const archived = await api('POST', `/products/${id}/archive`, undefined, key)
  expect(archived.status).toBe(200)
  expect(await api('POST', `/products/${id}/archive`, undefined, key)).toEqual(archived)
  expect(db.prepare(`SELECT COUNT(*) FROM request_keys WHERE body_hash = '' AND user_id = ?`).pluck().get(userId)).toBe(0)
})
