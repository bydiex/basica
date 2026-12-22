import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addUser, testApp } from '../testing'
import { hashPassword, verifyPassword } from './password'
import { slowSend, visitor } from './testing'

// Conferir senha é lento de propósito.
vi.setConfig({ testTimeout: 60_000 })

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

  const from = (app: ReturnType<typeof testApp>['app'], ip: string, email = 'dona@exemplo.test', password = 'errada') =>
    visitor(app).api('POST', '/auth/login', { email, password }, { 'x-forwarded-for': ip })

  it('10 senhas erradas trancam o e-mail só naquele endereço, mesmo em paralelo, e soltam depois', async () => {
    const { app } = await withPassword({ production: true })
    const tries = await Promise.all(Array.from({ length: 14 }, () => from(app, '10.0.0.1')))
    expect(tries.map((r) => r.status).sort()).toEqual([...Array(10).fill(401), ...Array(4).fill(429)])
    const blocked = await from(app, '10.0.0.1', undefined, PASSWORD)
    expect(blocked.status).toBe(429)
    expect(blocked.body.error.message).toMatch(/Espere 15 minutos/)
    expect((await from(app, '10.0.0.2', undefined, PASSWORD)).status).toBe(200)
    later(16)
    expect((await from(app, '10.0.0.1', undefined, PASSWORD)).status).toBe(200)
  })

  it('de muitos endereços juntos, o e-mail trava em 100', async () => {
    const { app } = await withPassword({ production: true })
    const tries = await Promise.all(Array.from({ length: 101 }, (_, i) => from(app, `10.0.1.${i}`)))
    expect(tries.filter((r) => r.status === 429)).toHaveLength(1)
    expect((await from(app, '10.0.2.1', undefined, PASSWORD)).status).toBe(429)
    expect((await from(app, '10.0.2.1', 'outra@exemplo.test')).status).toBe(401)
  })

  it('confere poucas senhas por vez e avisa quando a fila enche, sem parar o resto do site', async () => {
    const { app } = await withPassword({ production: true })
    const flood = Array.from({ length: 13 }, (_, i) => from(app, `10.0.3.${i}`, `p${i}@exemplo.test`))
    expect((await app.request('/api/health')).status).toBe(200)
    const answers = await Promise.all(flood)
    expect(answers.map((r) => r.status).sort()).toEqual([...Array(10).fill(401), ...Array(3).fill(503)])
    expect(answers.find((r) => r.status === 503)!.body.error).toMatchObject({ code: 'busy', message: expect.stringMatching(/Espere alguns segundos/) })
    expect((await from(app, '10.0.3.99', undefined, PASSWORD)).status).toBe(200)
  })

  it('se a senha é trocada ou o acesso desligado enquanto ela é conferida, não entra', async () => {
    const { app, db } = await withPassword()
    const during = async (change: string) => {
      const queue = Array.from({ length: 8 }, () => hashPassword('fila'))
      const v = visitor(app)
      const answer = v.api('POST', '/auth/login', { email: 'dona@exemplo.test', password: PASSWORD })
      await new Promise((r) => setTimeout(r, 20))
      db.exec(change)
      await Promise.all(queue)
      expect(v.jar.size).toBe(0)
      return (await answer).status
    }
    expect(await during('UPDATE users SET active = 0')).toBe(403)
    db.exec('UPDATE users SET active = 1')
    expect(await during(`UPDATE users SET password_hash = 'outra'`)).toBe(401)
    expect(db.prepare('SELECT COUNT(*) FROM sessions').pluck().get()).toBe(1)
  })

  it('trava por IP usando só o que o proxy acrescentou, e acerto não conta', async () => {
    const { app } = await withPassword({ production: true })
    const spoofing = (ip: string, i: number, password = 'errada') =>
      visitor(app).api('POST', '/auth/login', { email: password === PASSWORD ? 'dona@exemplo.test' : `p${i}@exemplo.test`, password }, { 'x-forwarded-for': `1.1.1.${i}, ${ip}` })
    for (let i = 0; i < 12; i++) expect((await spoofing('9.9.9.9', i, PASSWORD)).status).toBe(200)
    await Promise.all(Array.from({ length: 30 }, (_, i) => spoofing('9.9.9.9', i)))
    expect((await spoofing('9.9.9.9', 77)).status).toBe(429)
    expect((await spoofing('8.8.8.8', 78)).status).toBe(401)
    await Promise.all(Array.from({ length: 30 }, (_, i) => spoofing(`2001:db8:1:2::${i}`, i + 100)))
    expect((await spoofing('2001:db8:1:2:ffff::1', 79)).status).toBe(429)
    expect((await spoofing('2001:db8:1:3::1', 80)).status).toBe(401)
  })

  it('em IPv6, trocar de /64 dentro do mesmo /48 também trava', async () => {
    const { app } = await withPassword({ production: true })
    await Promise.all(Array.from({ length: 150 }, (_, i) => from(app, `2001:db8:7:${i % 6}::1`, `p${i}@exemplo.test`)))
    expect((await from(app, '2001:db8:7:99::1', 'nova@exemplo.test')).status).toBe(429)
    expect((await from(app, '2001:db8:8:99::1', 'nova@exemplo.test')).status).toBe(401)
  })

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
  /** Em produção, para cada pedido dizer de que endereço veio. */
  async function started(home = '7.7.7.7') {
    const t = testApp({ production: true })
    const ana = addUser(t.db, { name: 'Ana', email: 'ana@exemplo.test' })
    const desk = visitor(t.app)
    const at = (ip: string) => ({ 'x-forwarded-for': ip })
    const { body: start } = await desk.api('POST', '/auth/desktop/start', { challenge }, at(home))
    const claim = (v = verifier, ip = home) => desk.api('POST', '/auth/desktop/claim', { ticket: start.ticket, verifier: v }, at(ip))
    const page = (method: string, path: string, body?: unknown, ip = home, cookie = ana.cookie) =>
      visitor(t.app).api(method, `/auth/desktop/${start.ticket}${path}`, body, { ...at(ip), cookie: `__Host-${cookie}` })
    const approve = (code: string = start.code, ip = home, cookie = ana.cookie) => page('POST', '/approve', { code }, ip, cookie)
    const wrong = start.code === '0000' ? '1111' : '0000'
    return { ...t, ana, desk, start, claim, page, approve, wrong }
  }

  it('só entra depois de liberado com o código, com o verifier certo, uma vez', async () => {
    const { app, desk, start, claim, page, approve, db } = await started()
    expect(start.code).toMatch(/^\d{4}$/)
    expect(JSON.stringify(db.prepare('SELECT * FROM desktop_logins').all())).not.toContain(start.ticket)
    for (let i = 0; i < 40; i++) expect((await claim()).body.status).toBe('pending')
    expect((await visitor(app).api('GET', `/auth/desktop/${start.ticket}`)).status).toBe(401)
    expect((await visitor(app).api('POST', `/auth/desktop/${start.ticket}/approve`, { code: start.code })).status).toBe(401)
    expect((await approve()).status).toBe(200)
    expect((await approve()).status).toBe(200)
    expect((await claim('x'.repeat(43))).body.status).toBe('expired')
    expect(desk.jar.size).toBe(0)
    expect((await claim()).body.status).toBe('ok')
    expect((await desk.api('GET', '/auth/me')).body.user.email).toBe('ana@exemplo.test')
    expect(db.prepare(`SELECT COUNT(*) FROM sessions WHERE kind = 'desktop'`).pluck().get()).toBe(1)
    expect((await claim()).body.status).toBe('expired')
    expect((await approve()).status).toBe(410)
    expect((await page('GET', '')).status).toBe(410)
  })

  it('a página nunca recebe o código, e sem ele não libera', async () => {
    const { page, claim, start } = await started()
    expect((await page('GET', '')).body).toEqual({ ok: true })
    for (const body of [{}, { code: '' }, { code: '12' }, { code: 1234 }]) {
      const res = await page('POST', '/approve', body)
      expect(res.status).toBe(400)
      expect(JSON.stringify(res.body)).not.toContain(start.code)
    }
    expect((await claim()).body.status).toBe('pending')
  })

  it('5 códigos errados queimam o pedido, e nem o certo vale depois', async () => {
    const { approve, claim, wrong, db } = await started()
    for (const left of [/Faltam 4 tentativas/, /Faltam 3/, /Faltam 2/, /Falta 1 tentativa\./]) {
      const { status, body } = await approve(wrong)
      expect(status).toBe(400)
      expect(body.error.fields.code).toMatch(left)
    }
    expect((await approve(wrong)).status).toBe(410)
    expect((await approve()).status).toBe(410)
    expect((await claim()).body.status).toBe('expired')
    expect(db.prepare('SELECT COUNT(*) FROM desktop_logins').pluck().get()).toBe(0)
  })

  it('link mandado para outro lugar não abre nem libera, mesmo com o código certo', async () => {
    const { page, approve, claim } = await started()
    for (const res of [await page('GET', '', undefined, '8.8.8.8'), await approve(undefined, '8.8.8.8')]) {
      expect(res.status).toBe(403)
      expect(res.body.error).toMatchObject({ code: 'other_place', message: expect.stringMatching(/mesmo computador/) })
    }
    expect((await claim()).body.status).toBe('pending')
  })

  it('o aplicativo só busca a sessão no mesmo endereço em que pediu', async () => {
    const { approve, claim, desk } = await started()
    await approve()
    expect((await claim(undefined, '8.8.8.8')).body.status).toBe('expired')
    expect(desk.jar.size).toBe(0)
    expect((await claim()).body.status).toBe('ok')
  })

  it('em IPv6 o mesmo /64 é o mesmo lugar, e outro /64 não', async () => {
    const { approve, claim } = await started('2001:db8:1:2::10')
    expect((await approve(undefined, '2001:db8:1:3::10')).body.error.code).toBe('other_place')
    expect((await approve(undefined, '2001:db8:1:2:aaaa::1')).status).toBe(200)
    expect((await claim(undefined, '2001:db8:1:3::10')).body.status).toBe('expired')
    expect((await claim(undefined, '2001:db8:1:2:bbbb::1')).body.status).toBe('ok')
  })

  it('vence em 10 minutos, não troca de dono e não serve para quem foi desligado', async () => {
    const { db, claim, approve, ana } = await started()
    await approve()
    const other = addUser(db, { email: 'outra@exemplo.test' })
    expect((await approve(undefined, undefined, other.cookie)).status).toBe(410)
    db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(ana.id)
    expect((await claim()).body.status).toBe('expired')
    db.exec('UPDATE users SET active = 1')
    later(11)
    expect((await claim()).body.status).toBe('expired')
    expect((await approve()).status).toBe(410)
  })

  it('quem é desligado enquanto manda o código não libera', async () => {
    const { app, db, ana, start, claim } = await started()
    const res = await slowSend(app, {
      cookie: `__Host-${ana.cookie}`, path: `/auth/desktop/${start.ticket}/approve`, body: { code: start.code }, headers: { 'x-forwarded-for': '7.7.7.7' },
      meanwhile: () => { db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(ana.id) },
    })
    expect(res.status).toBe(401)
    db.exec('UPDATE users SET active = 1')
    expect((await claim()).body.status).toBe('pending')
  })

  it('trocar a senha derruba o pedido que já estava liberado', async () => {
    const { app, ana, approve, claim } = await started()
    await approve()
    expect((await visitor(app).api('POST', '/auth/password', { next: 'senha-nova-1' }, { cookie: `__Host-${ana.cookie}` })).status).toBe(200)
    expect((await claim()).body.status).toBe('expired')
  })

  it('limita pedidos novos e verifier errado', async () => {
    const { desk, claim } = await started()
    for (let i = 0; i < 20; i++) expect((await claim('y'.repeat(43))).status).toBe(200)
    expect((await claim()).status).toBe(429)
    const again = () => desk.api('POST', '/auth/desktop/start', { challenge }, { 'x-forwarded-for': '7.7.7.7' })
    for (let i = 0; i < 19; i++) await again()
    expect((await again()).status).toBe(429)
  })
})
