import { expect, it } from 'vitest'
import { asPeriod, periodRange } from './period'

it('traduz cada período em datas', () => {
  expect(periodRange('30dias', null, null, '2026-12-22')).toEqual({ from: '2026-11-23' })
  expect(periodRange('mes', null, null, '2026-12-22')).toEqual({ from: '2026-12-01' })
  expect(periodRange('mes-passado', null, null, '2026-01-31')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
  expect(periodRange('tudo')).toEqual({})
})
it('ignora data quebrada e período desconhecido no endereço', () => {
  expect(periodRange('datas', '2026-12-01', 'x')).toEqual({ from: '2026-12-01' })
  expect(asPeriod('ontem')).toBe('30dias')
})
