import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { ApiError } from '../lib/http'

const COST = { N: 2 ** 15, r: 8, p: 3 }
const KEY_BYTES = 32

const RUNNING = 2
const WAITING = 8
let running = 0
const waiting: (() => void)[] = []

/** Cada senha ocupa um núcleo e 32 MB por um instante. Passou da fila, recusa na hora, para o resto do site continuar andando. */
async function inTurn<T>(job: () => Promise<T>) {
  if (running < RUNNING) running++
  else if (waiting.length < WAITING) await new Promise<void>((go) => waiting.push(go))
  else throw new ApiError(503, 'busy', 'Tem muita gente entrando agora. Espere alguns segundos e tente de novo.')
  try { return await job() } finally {
    // Quem sai passa o lugar direto para o próximo da fila.
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

const derive = (password: string, salt: Buffer, size: number, cost: typeof COST) => inTurn(() => new Promise<Buffer>((resolve, reject) =>
  scrypt(password.normalize('NFKC'), salt, size, { ...cost, maxmem: 256 * cost.N * cost.r }, (err, key) => (err ? reject(err) : resolve(key)))))

const pack = (salt: Buffer, key: Buffer) =>
  ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64url'), key.toString('base64url')].join('$')

/** Senha que ninguém tem: conferir contra ela gasta o mesmo tempo de uma conta de verdade. */
const nobody = pack(randomBytes(16), randomBytes(KEY_BYTES))

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return pack(salt, await derive(password, salt, KEY_BYTES, COST))
}

export async function verifyPassword(password: string, stored: string | null | undefined) {
  const [, N, r, p, salt = '', key = ''] = (stored || nobody).split('$')
  const expected = Buffer.from(key, 'base64url')
  const actual = await derive(password, Buffer.from(salt, 'base64url'), expected.length, { N: Number(N), r: Number(r), p: Number(p) })
  return timingSafeEqual(actual, expected) && !!stored
}

const digest = (text: string) => createHash('sha256').update(text).digest()
/** Compara textos secretos em tempo constante, mesmo com tamanhos diferentes. */
export const sameText = (a: string, b: string) => timingSafeEqual(digest(a), digest(b))
