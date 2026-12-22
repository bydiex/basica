import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { email } from '../../shared/schemas'
import type { Config } from '../config'
import type { DB } from '../db/client'
import { logActivity, router, type Ctx } from '../lib/http'
import { acceptInvite, createAccount, findInvite, needsSetup, setupCodeOk } from './accounts'
import { spendIp } from './limits'
import { sameText } from './password'
import { cookieName, cookieOptions, endSessions, newToken, sessionUser, startSession, type UserRow } from './session'

export interface GoogleEndpoints { authorize: string; token: string; keys: JWTVerifyGetKey; fetch: (url: string, init: RequestInit) => Promise<Response> }
const google: GoogleEndpoints = {
  authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  keys: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
  fetch: (url, init) => fetch(url, init),
}

/** Só caminho de dentro do site. */
export const safePath = (path: string | undefined) =>
  path && path.length <= 500 && /^\/[^\\\p{Cc}]*$/u.test(path) && !path.includes('//') ? path : '/'

/**
 * O que precisa sobreviver à ida ao Google, num cookie de 10 minutos só deste navegador.
 * Não é assinado: cada campo é conferido na volta (state com o endereço, nonce com o id_token,
 * verifier pelo Google, convite e código no banco, voltar por safePath).
 */
const tripSchema = z.object({
  state: z.string().min(43), nonce: z.string().min(43), verifier: z.string().min(43),
  voltar: z.string(), convite: z.string().optional(), primeiro: z.string().optional(),
})
type Trip = z.infer<typeof tripSchema>
const tripCookie = (c: Ctx) => cookieName(c, '-google')

/** Quando não dá certo, a pessoa volta para a tela de onde saiu, com o motivo. */
function failure(erro: 'google' | 'sem-convite' | 'inativo', trip: Pick<Trip, 'voltar' | 'convite' | 'primeiro'> | null) {
  if (trip?.convite) return `/convite/${encodeURIComponent(trip.convite)}?erro=${erro}`
  if (trip?.primeiro) return `/primeiro-acesso?codigo=${encodeURIComponent(trip.primeiro)}&erro=${erro}`
  const voltar = safePath(trip?.voltar)
  return `/entrar?erro=${erro}${voltar === '/' ? '' : `&voltar=${encodeURIComponent(voltar)}`}`
}

function takeTrip(c: Ctx): Trip | null {
  const raw = getCookie(c, tripCookie(c))
  deleteCookie(c, tripCookie(c), cookieOptions(c))
  try { return tripSchema.parse(JSON.parse(raw ?? '')) } catch { return null }
}

const redirectUri = (config: Config) => `${config.publicUrl}/api/auth/google/callback`
const claimsSchema = z.object({
  sub: z.string().min(1), nonce: z.string(), email, email_verified: z.literal(true),
  name: z.string().trim().max(120).optional().catch(undefined), picture: z.url({ protocol: /^https$/ }).optional().catch(undefined),
})
type Claims = z.infer<typeof claimsSchema>

async function identify(at: GoogleEndpoints, config: Config, client: NonNullable<Config['google']>, code: string, trip: Trip): Promise<Claims> {
  const res = await at.fetch(at.token, {
    method: 'POST', signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, code_verifier: trip.verifier, redirect_uri: redirectUri(config),
      client_id: client.clientId, client_secret: client.clientSecret,
    }),
  })
  if (!res.ok) throw new Error(`o Google recusou o código (${res.status})`)
  const { id_token } = z.object({ id_token: z.string() }).parse(await res.json())
  const { payload } = await jwtVerify(id_token, at.keys, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: client.clientId,
    algorithms: ['RS256'], requiredClaims: ['exp', 'iat'], clockTolerance: 30,
  })
  const claims = claimsSchema.parse(payload)
  if (!sameText(claims.nonce, trip.nonce)) throw new Error('nonce diferente')
  return claims
}

/**
 * Acha ou cria a conta. Devolve o id, ou o motivo para a tela de entrada. Chame dentro de uma transação.
 * `signedIn` é quem já está com a sessão aberta neste navegador.
 */
function enter(db: DB, config: Config, who: Claims, trip: Trip, signedIn: number | undefined): number | 'google' | 'sem-convite' | 'inativo' {
  const user = (db.prepare('SELECT * FROM users WHERE google_sub = ?').get(who.sub)
    ?? db.prepare('SELECT * FROM users WHERE email = ?').get(who.email)) as UserRow | undefined
  if (user) {
    if (!user.active) return 'inativo'
    if (user.google_sub && user.google_sub !== who.sub) return 'google'
    // O Google prova de quem é o e-mail; a senha não. Outra pessoa pode ter criado a conta com ele, então nada do que valia antes continua.
    if (!user.google_sub && user.id !== signedIn) {
      db.prepare('UPDATE users SET password_hash = NULL WHERE id = ?').run(user.id)
      db.prepare('DELETE FROM password_links WHERE user_id = ?').run(user.id)
      endSessions(db, user.id)
      if (user.password_hash) logActivity(db, { userId: user.id, kind: 'acesso', summary: 'Entrou com o Google pela primeira vez, e a senha antiga deixou de valer' })
    }
    db.prepare('UPDATE users SET google_sub = ?, avatar_url = COALESCE(?, avatar_url) WHERE id = ?').run(who.sub, who.picture ?? null, user.id)
    return user.id
  }
  const account = { name: who.name || who.email, email: who.email, googleSub: who.sub, avatarUrl: who.picture }
  const invite = trip.convite ? findInvite(db, trip.convite) : undefined
  if (invite) return acceptInvite(db, invite, account)
  if (needsSetup(db) && setupCodeOk(config, trip.primeiro)) return createAccount(db, { ...account, role: 'owner' })
  return 'sem-convite'
}

export function googleRoutes(at: GoogleEndpoints = google) {
  const routes = router()

  routes.get('/google', (c) => {
    const config = c.get('config')
    const trip: Trip = {
      state: newToken(), nonce: newToken(), verifier: newToken(), voltar: safePath(c.req.query('voltar')),
      convite: c.req.query('convite')?.slice(0, 100), primeiro: c.req.query('primeiro')?.trim().slice(0, 200),
    }
    if (!config.google) return c.redirect(failure('google', trip))
    setCookie(c, tripCookie(c), JSON.stringify(trip), { ...cookieOptions(c), maxAge: 600 })
    const url = new URL(at.authorize)
    url.search = new URLSearchParams({
      client_id: config.google.clientId, redirect_uri: redirectUri(config), response_type: 'code', scope: 'openid email profile',
      state: trip.state, nonce: trip.nonce, prompt: 'select_account',
      code_challenge: createHash('sha256').update(trip.verifier).digest('base64url'), code_challenge_method: 'S256',
    }).toString()
    return c.redirect(url.toString())
  })

  routes.get('/google/callback', async (c) => {
    const config = c.get('config')
    const trip = takeTrip(c)
    const { state, code } = c.req.query()
    if (!config.google || !trip || !code || !state || !sameText(state, trip.state)) return c.redirect(failure('google', trip))
    try {
      const undo = spendIp(c, 'google', 20)
      const who = await identify(at, config, config.google, code, trip)
      const result = c.get('db').transaction(() => enter(c.get('db'), config, who, trip, sessionUser(c)?.id)).immediate()
      if (typeof result === 'string') return c.redirect(failure(result, trip))
      undo()
      startSession(c, result)
      return c.redirect(safePath(trip.voltar))
    } catch (e) {
      console.error('[google] não entrou:', e instanceof Error ? e.message : e)
      return c.redirect(failure('google', trip))
    }
  })

  return routes
}
