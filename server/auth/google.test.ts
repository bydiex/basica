import { Hono } from 'hono'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppEnv } from '../lib/http'
import { nowIso } from '../lib/http'
import { addUser, testApp } from '../testing'
import { googleRoutes, safePath } from './google'
import { createPasswordLink } from './passwordLink'
import { requireUser } from './session'
import { visitor } from './testing'

const good = await generateKeyPair('RS256')
const forged = await generateKeyPair('RS256')
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(good.publicKey)), kid: 'k', alg: 'RS256' }] })
const client = { clientId: 'cliente', clientSecret: 'segredo' }
const ana = { sub: 'g-ana', email: 'Ana@exemplo.test', email_verified: true, name: 'Ana', picture: 'https://lh3.googleusercontent.com/a' }

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

/** O Google de mentira: confere o PKCE e assina o id_token com o que o teste pedir. */
function setup(overrides: Parameters<typeof testApp>[0] = {}) {
  const t = testApp({ google: client, ...overrides })
  const { db, config } = t
  let challenge = ''
  let claims: Record<string, unknown> = ana
  let forge: { key?: CryptoKey; issuer?: string; audience?: string; expires?: string } = {}
  let nonce = ''
  const routes = googleRoutes({
    authorize: 'https://google.test/auth', token: 'https://google.test/token', keys,
    fetch: async (_url, init) => {
      const form = new URLSearchParams(String(init.body))
      if (createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== challenge) return new Response('{}', { status: 400 })
      expect(Object.fromEntries(form)).toMatchObject({ code: 'codigo', client_id: 'cliente', client_secret: 'segredo', redirect_uri: `${config.publicUrl}/api/auth/google/callback` })
      const id_token = await new SignJWT({ nonce, ...claims }).setProtectedHeader({ alg: 'RS256', kid: 'k' }).setIssuedAt()
        .setIssuer(forge.issuer ?? 'https://accounts.google.com').setAudience(forge.audience ?? 'cliente').setExpirationTime(forge.expires ?? '1h')
        .sign(forge.key ?? good.privateKey)
      return Response.json({ id_token })
    },
  })
  const app = new Hono<AppEnv>()
  app.use('*', async (c, next) => { c.set('db', db); c.set('config', config); await next() })
  app.route('/api/auth', routes)
  app.get('/api/quem', requireUser, (c) => c.json(c.get('user')))
  const v = visitor(app)

  const go = async (query = '') => {
    const url = new URL((await v.send('GET', `/auth/google${query}`)).headers.get('location')!)
    challenge = url.searchParams.get('code_challenge')!
    nonce = url.searchParams.get('nonce')!
    return url.searchParams
  }
  const back = async (state: string) => (await v.send('GET', `/auth/google/callback?code=codigo&state=${state}`)).headers.get('location')
  const login = async (query = '') => back((await go(query)).get('state')!)
  return { ...t, v, go, back, login, as: (c: Record<string, unknown>, f: typeof forge = {}) => { claims = { ...ana, ...c }; forge = f } }
}
const users = (db: ReturnType<typeof testApp>['db']) => db.prepare('SELECT email, role, google_sub FROM users ORDER BY id').all()

describe('voltar', () => {
  it('só aceita caminho de dentro do site', () => {
    expect(safePath('/pessoas/3?aba=entregas')).toBe('/pessoas/3?aba=entregas')
    for (const bad of [undefined, '', 'pessoas', '//mal.test', '/\\mal.test', '\\\\mal.test', '/\t/mal.test', '/\n/mal.test', '/x\r\nset-cookie:a=b', 'https://mal.test', 'javascript:alert(1)', '/.//mal.test'])
      expect(safePath(bad)).toBe('/')
  })
})

describe('entrar com o Google', () => {
  it('sem configuração volta para a tela de onde a pessoa saiu', async () => {
    const { v } = setup({ google: null })
    const sent = async (query: string) => (await v.send('GET', `/auth/google${query}`)).headers.get('location')
    expect(await sent('')).toBe('/entrar?erro=google')
    expect(await sent('?convite=abc')).toBe('/convite/abc?erro=google')
    expect(await sent('?primeiro=a%26b')).toBe('/primeiro-acesso?codigo=a%26b&erro=google')
    expect(v.jar.size).toBe(0)
  })

  it('quando falha, devolve o caminho, o convite ou o código, sem deixar sair do site', async () => {
    const { login, as } = setup()
    as({ email: 'dona@exemplo.test' }, { key: forged.privateKey })
    const ticket = '/entrar-no-aplicativo?ticket=a-b_c'
    expect(await login(`?voltar=${encodeURIComponent(ticket)}`)).toBe(`/entrar?erro=google&voltar=${encodeURIComponent(ticket)}`)
    expect(await login(`?voltar=${encodeURIComponent('//mal.test')}`)).toBe('/entrar?erro=google')
    expect(await login(`?convite=abc&voltar=${encodeURIComponent('/produtos')}`)).toBe('/convite/abc?erro=google')
    expect(await login(`?convite=${encodeURIComponent('/mal.test?x=1&erro=')}`)).toBe('/convite/%2Fmal.test%3Fx%3D1%26erro%3D?erro=google')
    expect(await login('?primeiro=codigo%20certo')).toBe('/primeiro-acesso?codigo=codigo%20certo&erro=google')
  })

  it('manda PKCE, state e nonce, liga a conta de mesmo e-mail e depois acha pelo sub', async () => {
    const { v, go, back, login, as, db } = setup()
    as({ email: 'DONA@exemplo.test', sub: 'g-dona' })
    const sent = await go('?voltar=/produtos')
    expect(Object.fromEntries(sent)).toMatchObject({ response_type: 'code', code_challenge_method: 'S256', scope: 'openid email profile' })
    expect(await back(sent.get('state')!)).toBe('/produtos')
    expect(users(db)).toEqual([{ email: 'dona@exemplo.test', role: 'owner', google_sub: 'g-dona' }])
    expect((await v.api('GET', '/quem')).body).toMatchObject({ hasGoogle: true, avatarUrl: ana.picture })
    expect([...v.jar.keys()]).toEqual(['basica'])
    as({ email: 'novo-email@exemplo.test', sub: 'g-dona' })
    expect(await login()).toBe('/')
    as({ email: 'dona@exemplo.test', sub: 'outra-pessoa' })
    expect(await login()).toBe('/entrar?erro=google')
  })

  it('não deixa voltar para fora do site', async () => {
    const { login, as } = setup()
    as({ email: 'dona@exemplo.test' })
    expect(await login(`?voltar=${encodeURIComponent('//mal.test')}`)).toBe('/')
  })

  it('recusa state errado, volta repetida e volta sem ter ido', async () => {
    const { go, back, as, v } = setup()
    as({ email: 'dona@exemplo.test' })
    expect(await back('x'.repeat(43))).toBe('/entrar?erro=google')
    const state = (await go()).get('state')!
    expect(await back('x'.repeat(43))).toBe('/entrar?erro=google')
    expect(await back(state)).toBe('/entrar?erro=google')
    expect(v.jar.size).toBe(0)
  })

  it.each([
    ['nonce de outro login', { nonce: 'outro' }, {}],
    ['e-mail não verificado', { email_verified: false }, {}],
    ['assinatura falsa', {}, { key: forged.privateKey }],
    ['outro emissor', {}, { issuer: 'https://mal.test' }],
    ['outro aplicativo', {}, { audience: 'outro' }],
    ['token vencido', {}, { expires: '-5m' }],
  ])('recusa %s', async (_name, claims, forge) => {
    const { login, as, v } = setup()
    as({ email: 'dona@exemplo.test', ...claims }, forge)
    expect(await login()).toBe('/entrar?erro=google')
    expect(v.jar.size).toBe(0)
  })

  it('e-mail desconhecido só entra com convite válido, uma vez, com o papel do convite', async () => {
    const { api, login, as, db } = setup()
    const invite = (await api('POST', '/team/invites', { name: 'Ana', role: 'owner' })).body
    const token = invite.url.split('/').at(-1)
    expect(await login()).toBe('/entrar?erro=sem-convite')
    expect(await login('?convite=inventado')).toBe('/convite/inventado?erro=sem-convite')
    expect(await login(`?convite=${token}`)).toBe('/')
    expect(users(db)[1]).toEqual({ email: 'ana@exemplo.test', role: 'owner', google_sub: 'g-ana' })
    as({ email: 'bia@exemplo.test', sub: 'g-bia' })
    expect(await login(`?convite=${token}`)).toBe(`/convite/${token}?erro=sem-convite`)
  })

  it('primeiro acesso pede o código certo e só vale sem ninguém cadastrado', async () => {
    const { login, as, db } = setup({ setupCode: 'codigo-certo' })
    expect(await login('?primeiro=codigo-certo')).toBe('/primeiro-acesso?codigo=codigo-certo&erro=sem-convite')
    db.exec('DELETE FROM users')
    expect(await login('?primeiro=errado')).toBe('/primeiro-acesso?codigo=errado&erro=sem-convite')
    expect(await login()).toBe('/entrar?erro=sem-convite')
    expect(await login('?primeiro=codigo-certo')).toBe('/')
    expect(users(db)).toEqual([{ email: 'ana@exemplo.test', role: 'owner', google_sub: 'g-ana' }])
    as({ email: 'bia@exemplo.test', sub: 'g-bia' })
    expect(await login('?primeiro=codigo-certo')).toBe('/primeiro-acesso?codigo=codigo-certo&erro=sem-convite')
  })

  it('quem foi desligado não entra, nem com convite novo', async () => {
    const { api, login, as, db } = setup()
    const token = (await api('POST', '/team/invites', { name: 'Ana' })).body.url.split('/').at(-1)
    db.exec('UPDATE users SET active = 0')
    as({ email: 'dona@exemplo.test' })
    expect(await login(`?convite=${token}`)).toBe(`/convite/${token}?erro=inativo`)
  })

  describe('primeira vez numa conta que já existe com o mesmo e-mail', () => {
    /** Conta da Ana com senha, sessão, link de senha e pedido do aplicativo já liberado. */
    function planted() {
      const t = setup()
      const { db, v } = t
      const { id, cookie } = addUser(db, { name: 'Ana', email: 'ana@exemplo.test', role: 'member' })
      db.prepare(`UPDATE users SET password_hash = 'senha-de-antes' WHERE id = ?`).run(id)
      createPasswordLink(db, id, t.userId)
      db.prepare(`INSERT INTO desktop_logins (ticket_hash, challenge, code, user_id, created_at, expires_at) VALUES ('t', 'c', '1234', ?, ?, '2999-01-01')`).run(id, nowIso())
      const left = () => ({
        password: db.prepare('SELECT password_hash FROM users WHERE id = ?').pluck().get(id),
        links: db.prepare('SELECT COUNT(*) FROM password_links WHERE user_id = ?').pluck().get(id),
        desktop: db.prepare('SELECT COUNT(*) FROM desktop_logins WHERE user_id = ?').pluck().get(id),
      })
      const oldWorks = async () => (await v.send('GET', '/quem', undefined, { cookie })).ok
      const enterAs = (c: string) => v.jar.set('basica', c.split('=')[1]!)
      return { ...t, id, cookie, left, oldWorks, enterAs }
    }
    const wiped = { password: null, links: 0, desktop: 0 }
    const kept = { password: 'senha-de-antes', links: 1, desktop: 1 }

    it('sem a sessão dela, apaga a senha, o link, as sessões e os pedidos do aplicativo', async () => {
      const { login, left, oldWorks, v, db, id } = planted()
      expect(await oldWorks()).toBe(true)
      expect(await login()).toBe('/')
      expect(left()).toEqual(wiped)
      expect(await oldWorks()).toBe(false)
      expect((await v.api('GET', '/quem')).body).toMatchObject({ email: 'ana@exemplo.test', hasPassword: false, hasGoogle: true })
      expect(db.prepare('SELECT summary FROM activity WHERE user_id = ?').pluck().all(id)).toEqual(['Entrou com o Google pela primeira vez, e a senha antiga deixou de valer'])
    })

    it('com a sessão de outra pessoa aberta, apaga do mesmo jeito', async () => {
      const { login, left, oldWorks, enterAs, db } = planted()
      enterAs(addUser(db, { name: 'Bia', email: 'bia@exemplo.test' }).cookie)
      expect(await login()).toBe('/')
      expect(left()).toEqual(wiped)
      expect(await oldWorks()).toBe(false)
    })

    it('com a própria sessão aberta, mantém tudo', async () => {
      const { login, left, oldWorks, enterAs, cookie } = planted()
      enterAs(cookie)
      expect(await login('?voltar=/ajustes/conta')).toBe('/ajustes/conta')
      expect(left()).toEqual(kept)
      expect(await oldWorks()).toBe(true)
    })

    it('depois de ligado, entrar de novo não mexe na senha nem nos outros aparelhos', async () => {
      const { login, left, oldWorks, v, db, id } = planted()
      db.prepare(`UPDATE users SET google_sub = 'g-ana' WHERE id = ?`).run(id)
      expect(await login()).toBe('/')
      expect(v.jar.has('basica')).toBe(true)
      expect(left()).toEqual(kept)
      expect(await oldWorks()).toBe(true)
    })

    it('quem está sem acesso não entra e nada muda', async () => {
      const { login, left, db, id } = planted()
      db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(id)
      expect(await login()).toBe('/entrar?erro=inativo')
      expect(left()).toEqual(kept)
    })
  })

  it('em produção guarda a ida num cookie __Host- de 10 minutos que volta do Google', async () => {
    const { v } = setup({ production: true, setupCode: 'x' })
    expect((await v.send('GET', '/auth/google')).headers.get('set-cookie'))
      .toMatch(/^__Host-basica-google=[^;]+; Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Lax$/)
  })
})
