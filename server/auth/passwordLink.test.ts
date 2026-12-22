import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addUser, testApp } from '../testing'
import { hashPassword, verifyPassword } from './password'
import { visitor } from './testing'

const OLD = 'senha-esquecida'
const NEW = 'senha-novinha'
const later = (minutes: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + minutes * 60_000 })
afterEach(() => { vi.useRealTimers() })

async function setup() {
  const t = testApp()
  const ana = addUser(t.db, { name: 'Ana', email: 'ana@exemplo.test', role: 'member' })
  t.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(OLD), ana.id)
  const create = (cookie?: string) => t.api('POST', `/team/${ana.id}/password-link`, undefined, { 'idempotency-key': 'k', ...(cookie ? { cookie } : {}) })
  const link = async () => {
    const { status, body } = await create()
    expect(status).toBe(200)
    const token = String(body.url).split('/').at(-1)!
    return { url: String(body.url), token, path: `/auth/password-link/${token}` }
  }
  const v = visitor(t.app)
  const login = (password: string) => visitor(t.app).api('POST', '/auth/login', { email: 'ana@exemplo.test', password })
  /** O link não abre, não troca a senha e não dá sessão. */
  const expectDead = async (path: string) => {
    const who = visitor(t.app)
    expect((await who.api('GET', path)).status).toBe(410)
    expect((await who.api('POST', path, { password: 'outra-senha-1' })).status).toBe(410)
    expect(who.jar.size).toBe(0)
  }
  return { ...t, ana, create, link, v, login, expectDead }
}

describe('link de nova senha', () => {
  it('mostra só o nome, troca a senha, entra e encerra as sessões antigas da pessoa', async () => {
    const { ana, link, v, app, api, login } = await setup()
    const old = visitor(app)
    await old.api('POST', '/auth/login', { email: 'ana@exemplo.test', password: OLD })
    const { url, path } = await link()
    expect(url).toMatch(/^http:\/\/localhost:5173\/nova-senha\/[\w-]{43}$/)
    expect(await v.api('GET', path)).toEqual({ status: 200, body: { name: 'Ana' } })
    expect((await v.api('POST', path, { password: 'curta' })).body.error.fields.password).toBeTruthy()
    expect(await v.api('POST', path, { password: NEW })).toMatchObject({ status: 200, body: { user: { id: ana.id, role: 'member' } } })
    expect((await v.api('GET', '/auth/me')).body.user.name).toBe('Ana')
    expect((await old.api('GET', '/auth/me')).status).toBe(401)
    expect((await api('GET', '/auth/me', undefined, { cookie: ana.cookie })).status).toBe(401)
    expect((await api('GET', '/auth/me')).status).toBe(200)
    expect((await login(OLD)).status).toBe(401)
    expect((await login(NEW)).status).toBe(200)
  })

  it('vale uma vez, mesmo com dois pedidos juntos', async () => {
    const { link, app, db, ana, expectDead } = await setup()
    const { path } = await link()
    const both = await Promise.all([NEW, 'outra-senha-1'].map((password) => visitor(app).api('POST', path, { password })))
    expect(both.map((r) => r.status).sort()).toEqual([200, 410])
    const winner = both[0]!.status === 200 ? NEW : 'outra-senha-1'
    const stored = db.prepare('SELECT password_hash FROM users WHERE id = ?').pluck().get(ana.id) as string
    expect(await verifyPassword(winner, stored)).toBe(true)
    await expectDead(path)
  })

  it('vence em 24 horas', async () => {
    const { link, v, expectDead } = await setup()
    const { path } = await link()
    later(24 * 60 - 1)
    expect((await v.api('GET', path)).status).toBe(200)
    vi.useRealTimers()
    later(24 * 60 + 1)
    await expectDead(path)
  })

  it('gerar outro invalida o anterior', async () => {
    const { link, v, expectDead } = await setup()
    const [first, second] = [await link(), await link()]
    await expectDead(first.path)
    expect((await v.api('POST', second.path, { password: NEW })).status).toBe(200)
  })

  it('desligar o acesso invalida, e religar não traz o link de volta', async () => {
    const { link, api, ana, create, expectDead } = await setup()
    const { path } = await link()
    await api('PATCH', `/team/${ana.id}`, { active: false })
    await expectDead(path)
    expect((await create()).body.error.code).toBe('inactive')
    await api('PATCH', `/team/${ana.id}`, { active: true })
    await expectDead(path)
  })

  it('só a pessoa responsável gera, e nunca para si', async () => {
    const { create, ana, api, app, userId, db } = await setup()
    expect((await create(ana.cookie)).status).toBe(403)
    expect((await visitor(app).api('POST', `/team/${ana.id}/password-link`)).status).toBe(401)
    expect((await api('POST', `/team/${userId}/password-link`)).body.error.code).toBe('self')
    expect((await api('POST', '/team/999/password-link')).status).toBe(404)
    expect(db.prepare('SELECT COUNT(*) FROM password_links').pluck().get()).toBe(0)
  })

  it.each([['perdeu o acesso', { active: false }], ['deixou de ser responsável', { role: 'member' }]])('quem gerou e %s não usa o link depois', async (_name, change) => {
    const { db, api, create, expectDead } = await setup()
    const bia = addUser(db, { name: 'Bia', email: 'bia@exemplo.test' })
    const { url } = (await create(bia.cookie)).body
    await api('PATCH', `/team/${bia.id}`, change)
    await expectDead(`/auth/password-link/${url.split('/').at(-1)}`)
  })

  it('trocar a própria senha também mata o link', async () => {
    const { link, api, ana, expectDead } = await setup()
    const { path } = await link()
    expect((await api('POST', '/auth/password', { current: OLD, next: NEW }, { cookie: ana.cookie })).status).toBe(200)
    await expectDead(path)
  })

  it('derruba o pedido do aplicativo do computador que já estava liberado', async () => {
    const { link, v, app, api, ana } = await setup()
    const verifier = 'v'.repeat(43)
    const desk = visitor(app)
    const { ticket, code } = (await desk.api('POST', '/auth/desktop/start', { challenge: createHash('sha256').update(verifier).digest('base64url') })).body
    expect((await api('POST', `/auth/desktop/${ticket}/approve`, { code }, { cookie: ana.cookie })).status).toBe(200)
    await v.api('POST', (await link()).path, { password: NEW })
    expect((await desk.api('POST', '/auth/desktop/claim', { ticket, verifier })).body.status).toBe('expired')
  })

  it('registra quem gerou e a troca, e não guarda o token em lugar nenhum', async () => {
    const { link, v, db, ana, userId } = await setup()
    const { token, path } = await link()
    const everything = () => JSON.stringify(['password_links', 'activity', 'request_keys'].map((t) => db.prepare(`SELECT * FROM ${t}`).all()))
    expect(everything()).not.toContain(token)
    await v.api('POST', path, { password: NEW })
    expect(everything()).not.toContain(token)
    expect(db.prepare('SELECT user_id, summary FROM activity ORDER BY id').all()).toEqual([
      { user_id: userId, summary: 'Criou um link de senha nova para Ana' },
      { user_id: ana.id, summary: 'Criou uma senha nova pelo link' },
    ])
  })

  it('limita quem tenta adivinhar, na consulta e no uso, e abrir o link certo não conta', async () => {
    const { link, v } = await setup()
    const { path } = await link()
    for (let i = 0; i < 25; i++) expect((await v.api('GET', path)).status).toBe(200)
    for (let i = 0; i < 20; i++) expect((await v.api(i % 2 ? 'GET' : 'POST', `/auth/password-link/x${i}`, i % 2 ? undefined : { password: NEW })).status).toBe(410)
    expect((await v.api('GET', path)).status).toBe(429)
    expect((await v.api('POST', path, { password: NEW })).status).toBe(429)
  })
})
