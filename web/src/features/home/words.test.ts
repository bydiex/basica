import { describe, expect, it } from 'vitest'
import { ago, comparedToLastMonth, dueWords, fullToday, greeting, settlePath } from './words'

const plain = (s: string | null) => s?.replace(/\u00a0/g, ' ')
const holder = (personId: number) => ({ personId, name: 'Ana', qty: 1, valueCents: 1, nextDueOn: null, overdue: false })

describe('palavras do início', () => {
  it('cumprimenta pelo horário de Minas', () => {
    expect(['T07:59:00Z', 'T08:00:00Z', 'T14:59:00Z', 'T15:00:00Z', 'T20:59:00Z', 'T21:00:00Z', 'T03:00:00Z'].map((t) => greeting(new Date(`2026-12-22${t}`))))
      .toEqual(['Boa noite', 'Bom dia', 'Bom dia', 'Boa tarde', 'Boa tarde', 'Boa noite', 'Boa noite'])
    expect(fullToday(new Date('2026-12-23T01:00:00Z'))).toBe('Terça-feira, 22 de dezembro')
  })

  it('compara com o mês passado sem desanimar', () => {
    expect(plain(comparedToLastMonth(53000, 30000, 'novembro'))).toBe('R$ 230 a mais que em novembro')
    expect(plain(comparedToLastMonth(30000, 53000, 'novembro'))).toBe('Faltam R$ 230 para alcançar novembro')
    expect(plain(comparedToLastMonth(30000, 30100, 'novembro'))).toBe('Falta R$ 1 para alcançar novembro')
    expect(comparedToLastMonth(100, 0, 'novembro')).toBe('Em novembro não houve vendas')
    expect(comparedToLastMonth(0, 0, 'novembro')).toBeNull()
  })

  it('diz quando é o acerto e quando algo aconteceu', () => {
    const base = '2026-12-22'
    expect(['2026-12-10', '2026-12-21', base, '2026-12-23', '2026-12-30', '2027-03-01', null].map((d) => dueWords(d, base))).toEqual([
      'Acerto atrasado há 12 dias', 'Acerto atrasado desde ontem', 'Acerto hoje', 'Acerto amanhã', 'Acerto em 8 dias', 'Acerto em 01/03/2027', 'Sem dia combinado',
    ])
    const now = new Date('2026-12-22T15:00:00Z')
    expect(['2026-12-22T15:00:30Z', '2026-12-22T14:48:00Z', '2026-12-22T10:05:00Z', '2026-12-22T01:00:00Z', '2026-12-18T15:00:00Z'].map((t) => ago(t, now)))
      .toEqual(['agora', 'há 12 min', 'hoje às 07:05', 'ontem às 22:00', 'há 4 dias'])
  })

  it('leva o acerto direto para a pessoa quando só há uma', () => {
    expect(settlePath([])).toBe('/pessoas')
    expect(settlePath([holder(7)])).toBe('/pessoas/7/acerto')
    expect(settlePath([holder(7), holder(8)])).toBe('/pessoas')
  })
})
