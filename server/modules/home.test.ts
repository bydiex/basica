import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Home } from '../../shared/types'
import { testApp } from '../testing'

const travel = (day: string) => vi.setSystemTime(new Date(`${day}T15:00:00Z`))

function setup() {
  const t = testApp()
  t.db.prepare("UPDATE sessions SET expires_at = '2099-01-01T00:00:00.000Z'").run()
  const post = async (path: string, body: unknown) => {
    const r = await t.api('POST', path, body)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    return r.body
  }
  const home = async () => (await t.api('GET', '/home')).body as Home
  const product = async (name: string, initialStock: number, minStock = 0) =>
    (await post('/products', { name, priceCents: 10000, costCents: 4000, initialStock, minStock })).id as number
  const person = async (name: string) => (await post('/people', { name, commissionBp: 3000 })).id as number
  return { ...t, post, home, product, person }
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); travel('2026-12-15') })
afterEach(() => { vi.useRealTimers() })

describe('GET /home', () => {
  it('começa vazia e marca cada passo conforme acontece', async () => {
    const t = setup()
    expect(await t.home()).toMatchObject({
      stock: { home: 0, out: 0, homeValueCents: 0, outValueCents: 0, products: 0 }, holders: [], overdue: [], lowStock: [], recent: [],
      month: { qty: 0, revenueCents: 0 }, lastMonth: { qty: 0 }, toReceiveCents: 0,
      steps: { hasProduct: false, hasPerson: false, hasDelivery: false, hasSettlement: false },
    })
    const productId = await t.product('Perfume', 5)
    const personId = await t.person('Ana')
    expect((await t.home()).steps).toEqual({ hasProduct: true, hasPerson: true, hasDelivery: false, hasSettlement: false })
    const delivery = await t.post('/deliveries', { personId, deliveredOn: '2026-12-15', items: [{ productId, qty: 2 }] })
    expect((await t.home()).steps.hasDelivery).toBe(true)
    await t.post(`/deliveries/${delivery.id}/cancel`, {})
    expect((await t.home()).steps.hasDelivery).toBe(false)
  })

  it('mostra onde está cada produto, do maior para o menor, e os acertos atrasados', async () => {
    const t = setup()
    const perfume = await t.product('Perfume', 20)
    const batom = await t.product('Batom', 1, 3)
    const [ana, bia, caio] = [await t.person('Ana'), await t.person('Bia'), await t.person('Caio')]
    travel('2026-11-01')
    await t.post('/deliveries', { personId: ana, deliveredOn: '2026-11-01', dueOn: '2026-12-14', items: [{ productId: perfume, qty: 3 }] })
    await t.post('/deliveries', { personId: ana, deliveredOn: '2026-11-01', dueOn: '2026-12-20', items: [{ productId: perfume, qty: 2 }] })
    await t.post('/deliveries', { personId: bia, deliveredOn: '2026-11-01', dueOn: '2026-12-15', items: [{ productId: perfume, qty: 7, priceCents: 8000 }] })
    await t.post('/deliveries', { personId: caio, deliveredOn: '2026-11-01', items: [{ productId: perfume, qty: 1 }] })
    travel('2026-12-15')

    const h = await t.home()
    expect(h.stock).toEqual({ home: 8, out: 13, homeValueCents: 80000, outValueCents: 116000, products: 2 })
    expect(h.holders).toEqual([
      { personId: bia, name: 'Bia', qty: 7, valueCents: 56000, nextDueOn: '2026-12-15', overdue: false },
      { personId: ana, name: 'Ana', qty: 5, valueCents: 50000, nextDueOn: '2026-12-14', overdue: true },
      { personId: caio, name: 'Caio', qty: 1, valueCents: 10000, nextDueOn: null, overdue: false },
    ])
    expect(h.overdue).toEqual([{ personId: ana, name: 'Ana', dueOn: '2026-12-14', qty: 3 }])
    expect(h.lowStock).toEqual([{ productId: batom, name: 'Batom', photoUrl: null, stock: 1, minStock: 3 }])
  })

  it('separa este mês do passado e não deixa crédito de uma pessoa esconder a dívida de outra', async () => {
    const t = setup()
    const perfume = await t.product('Perfume', 20)
    const [ana, bia] = [await t.person('Ana'), await t.person('Bia')]
    travel('2026-11-30')
    for (const personId of [ana, bia])
      await t.post('/deliveries', { personId, deliveredOn: '2026-11-30', items: [{ productId: perfume, qty: 5 }] })
    await t.post('/settlements', { personId: ana, settledOn: '2026-11-30', lines: [{ productId: perfume, sold: 1, returned: 0 }] })
    travel('2026-12-15')
    await t.post('/settlements', { personId: bia, settledOn: '2026-12-01', lines: [{ productId: perfume, sold: 2, returned: 1 }], payment: { amountCents: 20000, method: 'pix' } })

    const h = await t.home()
    expect(h.lastMonth).toEqual({ qty: 1, revenueCents: 10000, commissionCents: 3000, netCents: 7000, costCents: 4000, profitCents: 3000 })
    expect(h.month).toMatchObject({ qty: 2, revenueCents: 20000, netCents: 14000 })
    expect(h.toReceiveCents).toBe(7000)
    expect(h.steps.hasSettlement).toBe(true)
    expect(h.recent.length).toBeGreaterThan(0)
    expect(h.recent.length).toBeLessThanOrEqual(8)
    expect(h.recent[0]).toMatchObject({ userName: 'Dona', refType: 'settlement' })
  })
})
