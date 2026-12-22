import { expect, test } from 'vitest'
import { returnPath } from './returnPath'

const at = (raw: string | null) => returnPath(raw, 'https://basica.bydiex.com')

test('volta para a tela pedida, com busca', () => {
  expect(at('/pessoas/3/acerto?dia=1#fim')).toBe('/pessoas/3/acerto?dia=1#fim')
  expect(at('/entrar-no-aplicativo?ticket=abc')).toBe('/entrar-no-aplicativo?ticket=abc')
})

test.each([null, '', '//mal.com', '/\\mal.com', '/\t/mal.com', '/.//mal.com', 'https://mal.com/x', 'javascript:alert(1)', 'http://[', '/entrar', '/entrar?voltar=/entrar', '/api/backup'])(
  'manda para o início quando o endereço não serve: %j', (raw) => expect(at(raw)).toBe('/'))
