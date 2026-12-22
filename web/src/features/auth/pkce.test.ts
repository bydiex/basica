import { expect, test } from 'vitest'
import { challengeOf, newVerifier } from './pkce'

test('desafio igual ao exemplo da RFC 7636', async () => {
  expect(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
})

test('verifier novo a cada vez, no formato que o servidor aceita', () => {
  const [a, b] = [newVerifier(), newVerifier()]
  expect(a).toMatch(/^[\w-]{43}$/)
  expect(a).not.toBe(b)
})
