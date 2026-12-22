import type { MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { createHash, randomBytes } from 'node:crypto'
import type { User } from '../../shared/types'
import type { DB } from '../db/client'
import { nowIso, ownerOnly, signedOut, type AppEnv, type Ctx } from '../lib/http'

const DAYS = 60
export const cookieName = (c: Ctx, suffix = '') => `${c.get('config').production ? '__Host-' : ''}basica${suffix}`
export const cookieOptions = (c: Ctx) => ({ httpOnly: true, secure: c.get('config').production, sameSite: 'Lax', path: '/' }) as const
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
export const newToken = () => randomBytes(32).toString('base64url')

export interface UserRow {
  id: number; name: string; email: string; role: 'owner' | 'member'; avatar_url: string | null
  password_hash: string | null; google_sub: string | null; active: number; last_login_at: string | null
}
export const toUser = (r: UserRow): User => ({
  id: r.id, name: r.name, email: r.email, role: r.role, avatarUrl: r.avatar_url, hasPassword: !!r.password_hash, hasGoogle: !!r.google_sub,
})

export function startSession(c: Ctx, userId: number, kind: 'web' | 'desktop' = 'web') {
  const db = c.get('db')
  const token = newToken()
  const now = nowIso()
  const expires = new Date(Date.now() + DAYS * 86_400_000).toISOString()
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now)
  db.prepare('INSERT INTO sessions (token_hash, user_id, kind, user_agent, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(hashToken(token), userId, kind, c.req.header('user-agent')?.slice(0, 300) ?? null, now, now, expires)
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, userId)
  setCookie(c, cookieName(c), token, { ...cookieOptions(c), maxAge: DAYS * 86_400 })
}

export function endSession(c: Ctx) {
  const token = getCookie(c, cookieName(c))
  if (token) c.get('db').prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
  deleteCookie(c, cookieName(c), cookieOptions(c))
}

/** Tira a pessoa de todos os aparelhos, menos o de `keep`. Um pedido do aplicativo já liberado viraria sessão depois, então ele sai junto. */
export function endSessions(db: DB, userId: number, keep = '') {
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(userId, keep)
  db.prepare('DELETE FROM desktop_logins WHERE user_id = ?').run(userId)
}
export const endOtherSessions = (c: Ctx, userId: number) => endSessions(c.get('db'), userId, hashToken(getCookie(c, cookieName(c)) ?? ''))

export function sessionUser(c: Ctx): User | null {
  const token = getCookie(c, cookieName(c))
  if (!token) return null
  const db = c.get('db')
  const hash = hashToken(token)
  const row = db.prepare(`SELECT u.*, s.last_seen_at AS seen FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`).get(hash, nowIso()) as (UserRow & { seen: string }) | undefined
  if (!row) return null
  if (Date.now() - Date.parse(row.seen) > 3_600_000) db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(nowIso(), hash)
  return toUser(row)
}

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = sessionUser(c)
  if (!user) throw signedOut()
  c.set('user', user)
  // write() é síncrona e não lê o corpo, então o resumo dele fica pronto aqui.
  if (c.req.header('idempotency-key')) c.set('bodyHash', createHash('sha256').update(Buffer.from(await c.req.arrayBuffer())).digest('hex'))
  await next()
}
export function requireOwner(c: Ctx) {
  c.set('ownerOnly', true)
  if (c.get('user').role !== 'owner') throw ownerOnly()
}
