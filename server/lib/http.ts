import { Hono, type Context } from 'hono'
import { createHash } from 'node:crypto'
import type { z } from 'zod'
import type { User } from '../../shared/types'
import type { Config } from '../config'
import type { DB } from '../db/client'

export interface AppEnv {
  Variables: {
    db: DB; config: Config; user: User
    /** a rota passou por requireOwner() */
    ownerOnly?: boolean
    /** só existe quando o pedido traz Idempotency-Key */
    bodyHash?: string
  }
}
export type Ctx = Context<AppEnv>
export const router = () => new Hono<AppEnv>()

/** Erro que a pessoa vai ler. A mensagem é em português simples e diz o que fazer. */
export class ApiError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 415 | 429 | 503,
    public code: string, message: string, public fields?: Record<string, string>,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}
export const signedOut = () => new ApiError(401, 'signed_out', 'Entre de novo para continuar.')
export const ownerOnly = () => new ApiError(403, 'owner_only', 'Só quem é responsável pelo negócio pode fazer isso.')
export const notFound = (what: string) => new ApiError(404, 'not_found', `${what} não foi encontrado. Volte e tente de novo.`)

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value)
  if (r.success) return r.data
  const fields: Record<string, string> = {}
  for (const issue of r.error.issues) fields[issue.path.join('.') || '_'] ??= issue.message
  throw new ApiError(400, 'invalid', r.error.issues[0]?.message ?? 'Confira os dados.', fields)
}
export async function body<T extends z.ZodType>(c: Ctx, schema: T): Promise<z.output<T>> {
  let json: unknown
  try { json = await c.req.json() } catch { throw new ApiError(400, 'invalid', 'Não deu para ler os dados enviados.') }
  return parse(schema, json)
}
export function idParam(c: Ctx, key = 'id') {
  const n = Number(c.req.param(key))
  if (!Number.isSafeInteger(n) || n < 1) throw notFound('Este registro')
  return n
}
export const nowIso = () => new Date().toISOString()

/**
 * Relê o acesso de quem está gravando, que pode ter mudado depois que o pedido chegou.
 * write() já chama; quem usa a transação direto chama no começo dela.
 */
export function recheckUser(c: Ctx) {
  const role = c.get('db').prepare('SELECT role FROM users WHERE id = ? AND active = 1').pluck().get(c.get('user').id) as User['role'] | undefined
  if (!role) throw signedOut()
  if (c.get('ownerOnly') && role !== 'owner') throw ownerOnly()
}

/**
 * Roda uma gravação dentro de uma transação. Com o cabeçalho Idempotency-Key, repetir a
 * mesma chamada devolve a primeira resposta em vez de gravar de novo; com outros dados, recusa.
 * `run` precisa ser síncrona (better-sqlite3).
 */
export function write<T>(c: Ctx, run: (db: DB) => T): T {
  const db = c.get('db')
  const header = c.req.header('idempotency-key')
  const user = c.get('user')
  const bodyHash = c.get('bodyHash') ?? ''
  return db.transaction((): T => {
    recheckUser(c)
    if (!header) return run(db)
    const route = `${c.req.method} ${c.req.path}`
    const key = createHash('sha256').update(`${user.id}\n${route}\n${header}`).digest('hex')
    const seen = db.prepare('SELECT response, body_hash FROM request_keys WHERE key = ?').get(key) as { response: string; body_hash: string } | undefined
    if (seen) {
      if (seen.body_hash !== bodyHash) throw new ApiError(409, 'key_reused', 'Os dados mudaram depois do primeiro envio. Confira o que ficou salvo e tente de novo.')
      return JSON.parse(seen.response) as T
    }
    const result = run(db)
    db.prepare('INSERT INTO request_keys (key, user_id, route, body_hash, response, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(key, user.id, route, bodyHash, JSON.stringify(result ?? null), nowIso())
    return result
  }).immediate()
}

/** Linha do histórico "O que aconteceu". `summary` é uma frase pronta: "Entregou 5 produtos para Ana". */
export function logActivity(db: DB, a: { userId: number; kind: string; summary: string; refType?: string; refId?: number }) {
  db.prepare('INSERT INTO activity (user_id, kind, summary, ref_type, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(a.userId, a.kind, a.summary, a.refType ?? null, a.refId ?? null, nowIso())
}
