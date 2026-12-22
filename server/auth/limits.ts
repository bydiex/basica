import type { HttpBindings } from '@hono/node-server'
import type { DB } from '../db/client'
import { ApiError, type Ctx } from '../lib/http'

const WINDOW = 15 * 60_000
interface Entry { count: number; until: number }
const stores = new WeakMap<DB, Map<string, Entry>>()

/** Em produção vale o que o Traefik acrescentou no fim; o começo do cabeçalho quem escreve é o visitante. */
export function clientIp(c: Ctx) {
  const forwarded = c.get('config').production ? c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim() : undefined
  const ip = forwarded || (c.env as Partial<HttpBindings> | undefined)?.incoming?.socket?.remoteAddress || 'local'
  if (ip.includes('.') || !ip.includes(':')) return ip.replace(/^::ffff:/i, '')
  // Em IPv6 cada casa recebe um /64 inteiro, então ele conta como um endereço só.
  const [head = ''] = ip.split('::')
  return [...head.split(':'), '0', '0', '0'].slice(0, 4).join(':')
}

/**
 * Conta por endereço de internet. Em IPv6 conta também o /48, com folga de cinco vezes:
 * quem aluga um servidor costuma receber um inteiro, com 65 mil /64 para trocar.
 */
export function spendIp(c: Ctx, action: string, max: number) {
  const ip = clientIp(c)
  const undo = spend(c, `${action}:${ip}`, max)
  if (!ip.includes(':')) return undo
  const undoWide = spend(c, `${action}:${ip.split(':').slice(0, 3).join(':')}::/48`, max * 5)
  return () => { undo(); undoWide() }
}

/** Conta uma tentativa, ou recusa se passou de `max` em 15 minutos. Chame o retorno quando der certo, para não contar. */
export function spend(c: Ctx, key: string, max: number) {
  const db = c.get('db')
  const store = stores.get(db) ?? new Map<string, Entry>()
  stores.set(db, store)
  const now = Date.now()
  // A ordem do Map é a de criação e todas duram o mesmo tempo: as vencidas estão sempre no começo.
  for (const [k, e] of store) {
    if (e.until > now) break
    store.delete(k)
  }
  const entry = store.get(key) ?? { count: 0, until: now + WINDOW }
  store.set(key, entry)
  if (entry.count >= max) {
    const minutes = Math.ceil((entry.until - now) / 60_000)
    throw new ApiError(429, 'too_many', `Muitas tentativas seguidas. Espere ${minutes === 1 ? '1 minuto' : `${minutes} minutos`} e tente de novo.`)
  }
  entry.count++
  return () => { entry.count-- }
}
