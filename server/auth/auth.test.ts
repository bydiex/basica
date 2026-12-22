import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addUser, testApp } from '../testing'
import { hashPassword, verifyPassword } from './password'
import { visitor } from './testing'

const PASSWORD = 'perfume-da-ana'
const later = (minutes: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + minutes * 60_000 })
afterEach(() => { vi.useRealTimers() })

async function withPassword(overrides: Parameters<typeof testApp>[0] = {}) {
  const t = testApp(overrides)
  t.db.prepare('UPDATE users SET password_hash = ?').run(await hashPassword(PASSWORD))
  return t
}
function emptyApp(overrides: Parameters<typeof testApp>[0] = {}) {
  const t = testApp(overrides)
  t.db.exec('DELETE FROM users')
  return t
}

describe('senha', () => {
  it('guarda sal próprio e parâmetros, e só aceita a senha certa', async () => {
    const [a, b] = await Promise.all([hashPassword(PASSWORD), hashPassword(PASSWORD)])
    expect(a).toMatch(/^scrypt\$32768\$8\$3\$/)
    expect(a).not.toBe(b)
    expect(await verifyPassword(PASSWORD, a)).toBe(true)
    expect(await verifyPassword('outra', a)).toBe(false)
    expect(await verifyPassword(PASSWORD, null)).toBe(false)
  })
})

describe('entrar', () => {
  it('cria a sessão, devolve Me e sai', async () => {
    const { app } = await withPassword()
    const v = visitor(app)
    expect((await v.api('GET', '/auth/me')).status).toBe(401)
    const res = await v.api('POST', '/auth/login', { email: ' DONA@exemplo.test ', password: PASSWORD })
    expect(res).toMatchObject({ status: 200, body: { user: { email: 'dona@exemplo.test', hasPassword: true }, settings: { storeName: 'Básica' } } })
    const old = v.jar.get('basica')!
    expect((await v.api('GET', '/auth/me')).body).toEqual(res.body)
    await v.api('POST', '/auth/logout')
    expect(v.jar.size).toBe(0)
    expect((await v.api('GET', '/auth/me', undefined, { cookie: `basica=${old}` })).status).toBe(401)
  })

  it('responde igual para senha errada, e-mail inexistente e conta sem senha', async () => {
    const { app, db } = await withPassword()
    addUser(db, { email: 'google@exemplo.test' })
    const tries = ['dona@exemplo.test', 'ninguem@exemplo.test', 'google@exemplo.test'].map((email) => visitor(app).api('POST', '/auth/login', { email, password: 'errada' }))
    const [a, b, c] = await Promise.all(tries)
    expect(a!.status).toBe(401)
    expect(b).toEqual(a)
    expect(c).toEqual(a)
  })

  it('trava a força bruta por e-mail, mesmo em paralelo e de vários IPs, e solta depois', async () => {
    const { app } = await withPassword({ production: true })
    const attempt = (i: number, password: string) => visitor(app).api('POST', '/auth/login', { email: 'dona@exemplo.test', password }, { 'x-forwarded-for': `10.0.0.${i}` })
    const tries = await Promise.all(Array.from({ length: 14 }, (_, i) => attempt(i, 'errada')))
    expect(tries.map((r) => r.status).sort()).toEqual([...Array(10).fill(401), ...Array(4).fill(429)])
    const blocked = await attempt(99, PASSWORD)
    expect(blocked.status).toBe(429)
    expect(blocked.body.error.message).toMatch(/Espere 15 minutos/)
    later(16)
    expect((await attempt(99, PASSWORD)).status).toBe(200)
  })

  it('trava por IP usando só o que o proxy acrescentou, e acerto não conta', async () => {
    const { app } = await withPassword({ production: true })
    const from = (ip: string, i: number, password = 'errada') =>
      visitor(app).api('POST', '/auth/login', { email: password === PASSWORD ? 'dona@exemplo.test' : `p${i}@exemplo.test`, password }, { 'x-forwarded-for': `1.1.1.${i}, ${ip}` })
    for (let i = 0; i < 12; i++) expect((await from('9.9.9.9', i, PASSWORD)).status).toBe(200)
    await Promise.all(Array.from({ length: 30 }, (_, i) => from('9.9.9.9', i)))
    expect((await from('9.9.9.9', 77)).status).toBe(429)
    expect((await from('8.8.8.8', 78)).status).toBe(401)
    await Promise.all(Array.from({ length: 30 }, (_, i) => from(`2001:db8:1:2::${i}`, i + 100)))
    expect((await from('2001:db8:1:2:ffff::1', 79)).status).toBe(429)
  }, 60_000)

  it('não deixa entrar nem continuar quem foi desligado', async () => {
    const { app, db } = await withPassword()
    const v = visitor(app)
    await v.api('POST', '/auth/login', { email: 'dona@exemplo.test', password: PASSWORD })
    db.exec('UPDATE users SET active = 0')
    expect((await v.api('GET', '/auth/me')).status).toBe(401)
    expect((await v.api('POST', '/auth/login', { email: 'dona@exemplo.test', password: PASSWORD })).status).toBe(403)
  })

  it('em produção o cookie é __Host-, seguro e fora do alcance da página', async () => {
    const { app } = await withPassword({ production: true })
    const res = await visitor(app).send('POST', '/auth/login', { email: 'dona@exemplo.test', password: PASSWORD })
    expect(res.headers.get('set-cookie')).toMatch(/^__Host-basica=.+Path=\/; HttpOnly; Secure; SameSite=Lax/)
  })
})

describe('primeiro acesso', () => {
  const data = { code: 'codigo-certo', name: 'Marta', email: 'marta@exemplo.test', password: PASSWORD }

  it('cria a responsável uma vez só, mesmo com dois pedidos juntos', async () => {
    const { app, db } = emptyApp({ setupCode: 'codigo-certo', production: true })
    const v = visitor(app)
    expect((await v.api('GET', '/auth/config')).body).toEqual({ google: false, needsSetup: true })
    expect((await v.api('POST', '/auth/setup', { ...data, code: 'errado' })).status).toBe(403)
    const both = await Promise.all([v.api('POST', '/auth/setup', data), visitor(app).api('POST', '/auth/setup', { ...data, email: 'outra@exemplo.test' })])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    expect(db.prepare('SELECT role FROM users').pluck().all()).toEqual(['owner'])
    expect((await v.api('GET', '/auth/config')).body.needsSetup).toBe(false)
  })

  it('sem código configurado: fechado em produção, livre em desenvolvimento', async () => {
    const closed = emptyApp({ production: true })
    expect((await visitor(closed.app).api('POST', '/auth/setup', data)).body.error.code).toBe('setup_closed')
    const v = visitor(emptyApp().app)
    expect((await v.api('POST', '/auth/setup', { ...data, code: 'qualquer' })).body.user).toMatchObject({ name: 'Marta', role: 'owner' })
    expect((await v.api('GET', '/auth/me')).status).toBe(200)
  })

  it('limita quem tenta adivinhar o código', async () => {
    const v = visitor(emptyApp({ setupCode: 'codigo-certo' }).app)
    for (let i = 0; i < 10; i++) expect((await v.api('POST', '/auth/setup', { ...data, code: `x${i}` })).status).toBe(403)
    expect((await v.api('POST', '/auth/setup', data)).status).toBe(429)
  })
})

describe('convite', () => {
  const account = { name: 'Ana', email: 'ana@exemplo.test', password: PASSWORD }
  async function invited() {
    const t = testApp()
    const { body } = await t.api('POST', '/team/invites', { name: 'Ana' })
    return { ...t, invite: body, path: `/auth/invite/${body.url.split('/').at(-1)}` }
  }

  it('mostra quem convidou, cria a conta com o papel do convite e vale uma vez', async () => {
    const { app, path, invite, db } = await invited()
    expect(invite.url).toMatch(/^http:\/\/localhost:5173\/convite\/[\w-]{43}$/)
    const token = path.split('/').at(-1)!
    expect(JSON.stringify([db.prepare('SELECT * FROM invites').all(), db.prepare('SELECT * FROM request_keys').all()])).not.toContain(token)
    const v = visitor(app)
    expect((await v.api('GET', path)).body).toEqual({ name: 'Ana', storeName: 'Básica', invitedBy: 'Dona' })
    const both = await Promise.all([v.api('POST', path, account), v.api('POST', path, { ...account, email: 'outra@exemplo.test' })])
    expect(both.map((r) => r.status).sort()).toEqual([200, 410])
    expect(db.prepare('SELECT role FROM users WHERE id > 1').pluck().all()).toEqual(['member'])
    expect((await v.api('GET', '/auth/me')).body.user.role).toBe('member')
    expect((await visitor(app).api('GET', path)).status).toBe(410)
  })

  it('recusa vencido, cancelado e inventado', async () => {
    const { app, path, invite, api } = await invited()
    const v = visitor(app)
    expect((await v.api('POST', '/auth/invite/inventado', account)).status).toBe(410)
    later(7 * 24 * 60 + 1)
    expect((await v.api('GET', path)).status).toBe(410)
    expect((await v.api('POST', path, account)).status).toBe(410)
    vi.useRealTimers()
    expect((await api('DELETE', `/team/invites/${invite.id}`)).status).toBe(200)
    expect((await v.api('POST', path, account)).status).toBe(410)
  })

  it('e-mail que já tem conta não gasta o convite', async () => {
    const { app, path } = await invited()
    const v = visitor(app)
    expect((await v.api('POST', path, { ...account, email: 'DONA@exemplo.test' })).body.error.fields.email).toBeTruthy()
    expect((await v.api('POST', path, account)).status).toBe(200)
  })
})

describe('minha conta', () => {
  it('troca a senha com a atual, derruba os outros aparelhos e mantém este', async () => {
    const { app } = await withPassword()
    const login = { email: 'dona@exemplo.test', password: PASSWORD }
    const [here, other] = [visitor(app), visitor(app)]
    await here.api('POST', '/auth/login', login)
    await other.api('POST', '/auth/login', login)
    expect((await here.api('POST', '/auth/password', { next: 'senha-nova-1' })).status).toBe(400)
    expect((await here.api('POST', '/auth/password', { current: 'errada', next: 'senha-nova-1' })).body.error.fields.current).toBeTruthy()
    expect((await here.api('POST', '/auth/password', { current: PASSWORD, next: 'senha-nova-1' }, { 'idempotency-key': 'k1' })).status).toBe(200)
    expect((await here.api('GET', '/auth/me')).status).toBe(200)
    expect((await other.api('GET', '/auth/me')).status).toBe(401)
    expect((await other.api('POST', '/auth/login', login)).status).toBe(401)
    expect((await other.api('POST', '/auth/login', { ...login, password: 'senha-nova-1' })).status).toBe(200)
  })

  it('quem entrou pelo Google cria a primeira senha sem a atual, e muda o nome', async () => {
    const { api } = testApp()
    expect((await api('POST', '/auth/password', { next: 'senha-nova-1' })).status).toBe(200)
    expect((await api('PATCH', '/auth/me', { name: 'Marta' })).body.user).toMatchObject({ name: 'Marta', hasPassword: true })
  })
})

describe('entrar pelo aplicativo de computador', () => {
  const verifier = 'v'.repeat(43)
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  async function started() {
    const t = testApp()
    const desk = visitor(t.app)
    const { body } = await desk.api('POST', '/auth/desktop/start', { challenge })
    const claim = (v = verifier) => desk.api('POST', '/auth/desktop/claim', { ticket: body.ticket, verifier: v })
    return { ...t, desk, start: body, claim }
  }

  it('só entra depois de liberado, com o verifier certo, uma vez', async () => {
    const { api, app, desk, start, claim, db } = await started()
    expect(start.code).toMatch(/^\d{4}$/)
    expect(JSON.stringify(db.prepare('SELECT * FROM desktop_logins').all())).not.toContain(start.ticket)
    for (let i = 0; i < 40; i++) expect((await claim()).body.status).toBe('pending')
    expect((await visitor(app).api('GET', `/auth/desktop/${start.ticket}`)).status).toBe(401)
    expect((await visitor(app).api('POST', `/auth/desktop/${start.ticket}/approve`)).status).toBe(401)
    expect((await api('GET', `/auth/desktop/${start.ticket}`)).body).toEqual({ code: start.code })
    expect((await api('POST', `/auth/desktop/${start.ticket}/approve`)).status).toBe(200)
    expect((await claim('x'.repeat(43))).body.status).toBe('expired')
    expect(desk.jar.size).toBe(0)
    expect((await claim()).body.status).toBe('ok')
    expect((await desk.api('GET', '/auth/me')).body.user.email).toBe('dona@exemplo.test')
    expect(db.prepare(`SELECT COUNT(*) FROM sessions WHERE kind = 'desktop'`).pluck().get()).toBe(1)
    expect((await claim()).body.status).toBe('expired')
    expect((await api('POST', `/auth/desktop/${start.ticket}/approve`)).status).toBe(410)
  })

  it('vence em 10 minutos, não troca de dono e não serve para quem foi desligado', async () => {
    const { api, app, db, start, claim } = await started()
    await api('POST', `/auth/desktop/${start.ticket}/approve`)
    const other = addUser(db, { email: 'outra@exemplo.test' })
    expect((await visitor(app).api('POST', `/auth/desktop/${start.ticket}/approve`, undefined, { cookie: other.cookie })).status).toBe(410)
    db.exec(`UPDATE users SET active = 0 WHERE email = 'dona@exemplo.test'`)
    expect((await claim()).body.status).toBe('expired')
    db.exec('UPDATE users SET active = 1')
    later(11)
    expect((await claim()).body.status).toBe('expired')
    expect((await api('POST', `/auth/desktop/${start.ticket}/approve`)).status).toBe(410)
  })

  it('limita pedidos novos e verifier errado', async () => {
    const { desk, claim } = await started()
    for (let i = 0; i < 20; i++) expect((await claim('y'.repeat(43))).status).toBe(200)
    expect((await claim()).status).toBe(429)
    for (let i = 0; i < 19; i++) await desk.api('POST', '/auth/desktop/start', { challenge })
    expect((await desk.api('POST', '/auth/desktop/start', { challenge })).status).toBe(429)
  })
})
