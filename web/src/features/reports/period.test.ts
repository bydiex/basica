import { describe, expect, it } from 'vitest'
import type { Totals } from '@shared/types'
import { axisMoney, axisTicks, bucketLong, bucketShort, comparedToBefore, headline, periodWords, rangeOf, rangeProblem, readPeriod, writePeriod } from './period'

const now = '2026-12-22'
const plain = (s: string | null) => s?.replace(/\u00a0/g, ' ')
const totals = (qty: number, revenueCents: number, netCents = revenueCents): Totals =>
  ({ qty, revenueCents, netCents, commissionCents: revenueCents - netCents, costCents: 0, profitCents: netCents })

describe('período', () => {
  it('transforma cada botão em datas', () => {
    expect(rangeOf('mes', now)).toEqual({ from: '2026-12-01', to: now })
    expect(rangeOf('mes-passado', now)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(rangeOf('mes-passado', '2027-01-31')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(rangeOf('3-meses', now)).toEqual({ from: '2026-10-01', to: now })
    expect(rangeOf('3-meses', '2027-01-05')).toEqual({ from: '2026-11-01', to: '2027-01-05' })
    expect(rangeOf('ano', now)).toEqual({ from: '2026-01-01', to: now })
  })

  it('guarda e lê do endereço, e não quebra com endereço estragado', () => {
    const range = { from: '2026-12-03', to: '2026-12-15' }
    expect(readPeriod(new URLSearchParams(writePeriod('datas', range)), now)).toEqual({ preset: 'datas', ...range })
    expect(writePeriod('mes', range)).toEqual({})
    for (const bad of ['', 'periodo=nada', 'periodo=datas', 'periodo=datas&de=2026-02-30&ate=2026-03-01', 'periodo=datas&de=x&ate=2026-13-45', 'periodo=datas&de=2026-12-05&ate=2026-12-01'])
      expect(readPeriod(new URLSearchParams(bad), now).preset).toBe('mes')
  })

  it('explica o que há de errado nas datas', () => {
    expect(rangeProblem({ from: '', to: now }, now)).toBe('Escolha o primeiro e o último dia.')
    expect(rangeProblem({ from: '2026-12-10', to: '2026-12-01' }, now)).toBe('O começo precisa vir antes do fim.')
    expect(rangeProblem({ from: now, to: '2026-12-23' }, now)).toBe('O último dia pode ser no máximo hoje.')
    expect(rangeProblem({ from: '0202-12-10', to: now }, now)).toContain('a partir de')
    expect(rangeProblem({ from: now, to: now }, now)).toBeNull()
  })

  it('diz o período em português', () => {
    const words = (from: string, to: string, at = now) => periodWords({ from, to }, at)
    expect(words('2026-12-01', now)).toBe('Em dezembro')
    expect(words('2026-11-01', '2026-11-30')).toBe('Em novembro')
    expect(words('2025-11-01', '2025-11-30')).toBe('Em novembro de 2025')
    expect(words('2026-10-01', now)).toBe('De outubro a dezembro')
    expect(words('2026-11-01', '2027-01-05', '2027-01-05')).toBe('De novembro de 2026 a janeiro de 2027')
    expect(words('2026-01-01', now)).toBe('Em 2026')
    expect(words('2026-03-12', now)).toBe('Desde 12 de março')
    expect(words('2025-03-12', now)).toBe('Desde 12 de março de 2025')
    expect(words(now, now)).toBe('Hoje')
    expect(words('2026-12-05', '2026-12-05')).toBe('Em 5 de dezembro')
    expect(words('2026-12-03', '2026-12-15')).toBe('De 3 a 15 de dezembro')
    expect(words('2026-11-03', '2026-12-15')).toBe('De 3 de novembro a 15 de dezembro')
  })
})

describe('frases', () => {
  it('resume as vendas', () => {
    const at = { from: '2026-12-01', to: now }
    expect(plain(headline({ ...at, totals: totals(42, 260000, 183000) }, now))).toBe('Em dezembro você vendeu 42 produtos e recebe R$ 1.830.')
    expect(plain(headline({ ...at, totals: totals(1, 1050, 1050) }, now))).toBe('Em dezembro você vendeu 1 produto e recebe R$ 10,50.')
    expect(headline({ ...at, totals: totals(0, 0) }, now)).toBe('Em dezembro você ainda não vendeu nada.')
    expect(headline({ from: '2026-11-01', to: '2026-11-30', totals: totals(0, 0) }, now)).toBe('Em novembro você não vendeu nada.')
  })

  it('compara com os dias anteriores só quando houve venda neles', () => {
    const at = { from: '2026-12-01', to: now }
    expect(plain(comparedToBefore({ ...at, totals: totals(3, 53000), previous: totals(2, 30000) }))).toBe('Você vendeu R$ 230 a mais que nos 22 dias anteriores.')
    expect(plain(comparedToBefore({ ...at, totals: totals(2, 30000), previous: totals(3, 53000) }))).toBe('Você vendeu R$ 230 a menos que nos 22 dias anteriores.')
    expect(comparedToBefore({ ...at, totals: totals(2, 30000), previous: totals(0, 0) })).toBeNull()
  })

  it('nomeia o eixo do gráfico', () => {
    expect(bucketShort('2026-12-05', 'day')).toBe('5/12')
    expect(bucketShort('2026-12', 'month')).toBe('dez/26')
    expect(bucketLong('2026-12-12', 'day')).toBe('sábado, 12 de dezembro')
    expect(bucketLong('2026-12', 'month')).toBe('dezembro de 2026')
    expect(axisTicks(24380)).toEqual([0, 10000, 20000, 30000])
    expect(axisTicks(21600000)).toEqual([0, 10000000, 20000000, 30000000])
    expect(axisTicks(40000)).toEqual([0, 10000, 20000, 30000, 40000])
    expect(axisTicks(0)).toEqual([0])
    expect([0, 50000, 150000].map(axisMoney(150000)).map(plain)).toEqual(['R$ 0', 'R$ 500', 'R$ 1.500'])
    expect([0, 750000, 1500000].map(axisMoney(1500000)).map(plain)).toEqual(['R$ 0', 'R$ 7,5 mil', 'R$ 15 mil'])
  })
})
