import { expect, it, vi } from 'vitest'
import { hashPassword, verifyPassword } from './password'

const seen = vi.hoisted(() => ({ now: 0, most: 0, fail: false }))
vi.mock('node:crypto', async (original) => {
  const real = await original<typeof import('node:crypto')>()
  const scrypt = (password: string, salt: Buffer, size: number, options: import('node:crypto').ScryptOptions, done: (e: Error | null, key: Buffer) => void) => {
    seen.most = Math.max(seen.most, ++seen.now)
    real.scrypt(password, salt, size, { ...options, N: 2 ** 10 }, (e, key) => { seen.now--; done(seen.fail ? new Error('falhou') : e, key) })
  }
  return { ...real, scrypt }
})

it('roda no máximo 2 de cada vez, guarda 8 na fila e recusa o resto com 503', async () => {
  const results = await Promise.allSettled(Array.from({ length: 13 }, () => hashPassword('senha-boa')))
  expect(seen.most).toBe(2)
  expect(results.map((r) => r.status)).toEqual([...Array(10).fill('fulfilled'), ...Array(3).fill('rejected')])
  expect(results.at(-1)).toMatchObject({ reason: { status: 503, code: 'busy' } })
})

it('solta o lugar também quando dá erro, e a fila segue', async () => {
  seen.fail = true
  const failed = await Promise.allSettled(Array.from({ length: 6 }, () => verifyPassword('senha-boa', null)))
  expect(failed.every((r) => r.status === 'rejected')).toBe(true)
  seen.fail = false
  const after = await Promise.allSettled(Array.from({ length: 10 }, () => hashPassword('senha-boa')))
  expect(after.every((r) => r.status === 'fulfilled')).toBe(true)
  expect(seen).toMatchObject({ now: 0, most: 2 })
})
