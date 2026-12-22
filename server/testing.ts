import { createApp } from './app'
import { hashToken, newToken } from './auth/session'
import { loadConfig, type Config } from './config'
import { openDb, type DB } from './db/client'
import { nowIso } from './lib/http'

export function addUser(db: DB, o: { name?: string; email?: string; role?: 'owner' | 'member' } = {}) {
  const id = Number(db.prepare('INSERT INTO users (name, email, role, created_at) VALUES (?, ?, ?, ?)')
    .run(o.name ?? 'Dona', o.email ?? 'dona@exemplo.test', o.role ?? 'owner', nowIso()).lastInsertRowid)
  const token = newToken()
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(hashToken(token), id, nowIso(), nowIso(), new Date(Date.now() + 86_400_000).toISOString())
  return { id, cookie: `basica=${token}` }
}

/** Aplicativo em memória com a dona já dentro. `api` chama como ela e devolve status e JSON. */
export function testApp(overrides: Partial<Config> = {}) {
  const db = openDb(':memory:')
  const config: Config = { ...loadConfig({}), ...overrides }
  const app = createApp(db, config)
  const { id: userId, cookie } = addUser(db)
  const api = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> => {
    const res = await app.request(`/api${path}`, {
      method, headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null }
  }
  return { db, config, app, userId, api }
}
