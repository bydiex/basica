import { describe, expect, it } from 'vitest'
import { addDays, daysBetween, endOfMonth, relativeDay, today } from './dates'
import { parseMoney } from './money'
import { allocate, commissionOf, settlementTotals, type OpenItem } from './rules'

const item = (o: Partial<OpenItem> = {}): OpenItem =>
  ({ deliveryItemId: 1, deliveredOn: '2026-01-01', remaining: 5, priceCents: 10_000, commissionBp: 3000, ...o })

describe('acerto', () => {
  it('baixa primeiro o que foi entregue antes, cada parte com seu preço', () => {
    const a = allocate([
      item({ deliveryItemId: 2, deliveredOn: '2026-02-01', remaining: 3, priceCents: 12_000 }),
      item({ deliveryItemId: 1, deliveredOn: '2026-01-01', remaining: 2 }),
    ], 3, 1)
    expect(a).toEqual([
      { deliveryItemId: 1, sold: 2, returned: 0, priceCents: 10_000, totalCents: 20_000, commissionCents: 6_000 },
      { deliveryItemId: 2, sold: 1, returned: 1, priceCents: 12_000, totalCents: 12_000, commissionCents: 3_600 },
    ])
  })
  it('não deixa passar do que está com a pessoa', () => {
    expect(() => allocate([item({ remaining: 2 })], 2, 1)).toThrow(/passam/)
    expect(() => allocate([item()], -1, 0)).toThrow()
    expect(() => allocate([item()], 1.5, 0)).toThrow()
  })
  it('soma total, comissão e o que a pessoa paga', () => {
    expect(settlementTotals([{ items: [item()], sold: 2, returned: 1 }]))
      .toEqual({ sold: 2, returned: 1, totalCents: 20_000, commissionCents: 6_000, netCents: 14_000 })
  })
  it('arredonda a comissão em centavos', () => {
    expect(commissionOf(3333, 3333)).toBe(1111)
    expect(commissionOf(10_000, 0)).toBe(0)
  })
})

describe('dinheiro e datas', () => {
  it('entende o jeito brasileiro de escrever valores', () => {
    expect(parseMoney('1.234,56')).toBe(123_456)
    expect(parseMoney('R$ 12')).toBe(1_200)
    expect(parseMoney('1.500')).toBe(150_000)
    expect(parseMoney('12.50')).toBe(1_250)
    expect(parseMoney('0,1')).toBe(10)
    expect(parseMoney('abc')).toBeNull()
    expect(parseMoney('')).toBeNull()
  })
  it('usa o dia de Minas mesmo quando em UTC já virou', () => {
    expect(today(new Date('2026-12-23T02:30:00Z'))).toBe('2026-12-22')
  })
  it('faz contas com dias', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(daysBetween('2026-12-01', '2026-12-22')).toBe(21)
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29')
    expect(relativeDay('2026-12-21', '2026-12-22')).toBe('ontem')
  })
})
