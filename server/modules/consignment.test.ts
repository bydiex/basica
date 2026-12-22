import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, formatDay, formatDayLong, today } from '../../shared/dates'
import { commissionOf } from '../../shared/rules'
import type { DeliveryDetail, HoldingLine, Payment, SettlementDetail } from '../../shared/types'
import type { DB } from '../db/client'
import { nowIso } from '../lib/http'
import { moveStock } from '../lib/stock'
import { testApp } from '../testing'
import { getBalance, getHolding } from './people'

const now = today()
const ago = (days: number) => addDays(now, -days)

let t: ReturnType<typeof testApp>
let db: DB
beforeEach(() => { t = testApp(); db = t.db })

function addProduct(name: string, stock = 0, priceCents = 10_000, costCents = 4_000) {
  const id = Number(db.prepare('INSERT INTO products (name, price_cents, cost_cents, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(name, priceCents, costCents, nowIso(), nowIso()).lastInsertRowid)
  moveStock(db, { productId: id, qty: stock, kind: 'inicial', userId: t.userId })
  return id
}
const addPerson = (name: string, commissionBp = 3000) =>
  Number(db.prepare('INSERT INTO people (name, commission_bp, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run(name, commissionBp, nowIso(), nowIso()).lastInsertRowid)
const archive = (table: 'people' | 'products', id: number) =>
  db.prepare(`UPDATE ${table} SET archived_at = ? WHERE id = ?`).run(nowIso(), id)

async function ok<T>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  const res = await t.api(method, path, body, headers)
  expect(res, `${method} ${path}`).toMatchObject({ status: 200 })
  return res.body as T
}
/** Tudo o que importa no banco. Uma recusa não pode mudar nada disto. */
const snapshot = () => JSON.stringify(
  ['products', 'stock_moves', 'deliveries', 'delivery_items', 'settlements', 'settlement_lines', 'direct_sales', 'sale_lines', 'payments', 'activity']
    .map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()))
async function refused(status: number, code: string, method: string, path: string, body?: unknown) {
  const before = snapshot()
  const res = await t.api(method, path, body)
  expect(res, `${method} ${path}`).toMatchObject({ status, body: { error: { code } } })
  expect(snapshot()).toBe(before)
  expect(res.body.error.message).not.toMatch(/[—–]|undefined|null/)
  return res.body.error as { message: string; fields?: Record<string, string> }
}

const deliver = (personId: number, items: { productId: number; qty: number; priceCents?: number; commissionBp?: number }[], deliveredOn = now, dueOn?: string) =>
  ok<DeliveryDetail>('POST', '/deliveries', { personId, deliveredOn, dueOn, items })
const settle = (personId: number, lines: { productId: number; sold: number; returned: number }[], settledOn = now, extra: object = {}) =>
  ok<SettlementDetail>('POST', '/settlements', { personId, settledOn, lines, ...extra })
const stockOf = (id: number) => db.prepare('SELECT stock FROM products WHERE id = ?').pluck().get(id)
const lastActivity = () => (db.prepare('SELECT summary FROM activity ORDER BY id DESC LIMIT 1').pluck().get() as string).replace(/\u00a0/g, ' ')

function checkInvariants() {
  const num = (sql: string, ...args: unknown[]) => db.prepare(sql).pluck().get(...args) as number
  for (const p of db.prepare('SELECT id, stock FROM products').all() as { id: number; stock: number }[]) {
    const moved = (kinds: string) => num(`SELECT COALESCE(SUM(qty), 0) FROM stock_moves WHERE product_id = ? AND kind IN (${kinds})`, p.id)
    expect(p.stock).toBe(num('SELECT COALESCE(SUM(qty), 0) FROM stock_moves WHERE product_id = ?', p.id))
    const out = num(`SELECT COALESCE(SUM(i.qty - i.sold - i.returned), 0) FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id
      WHERE i.product_id = ? AND d.canceled_at IS NULL`, p.id)
    const sold = num('SELECT COALESCE(SUM(qty), 0) FROM sale_lines WHERE product_id = ? AND canceled_at IS NULL', p.id)
    expect(p.stock + out + sold - moved("'perda'")).toBe(moved("'inicial', 'entrada', 'ajuste'"))
  }
  const items = db.prepare(`
    SELECT i.id, i.sold, i.returned, d.canceled_at,
      (SELECT COALESCE(SUM(qty), 0) FROM sale_lines v WHERE v.delivery_item_id = i.id AND v.canceled_at IS NULL) AS sale_qty,
      (SELECT COALESCE(SUM(l.sold), 0) FROM settlement_lines l JOIN settlements s ON s.id = l.settlement_id
       WHERE l.delivery_item_id = i.id AND s.canceled_at IS NULL) AS line_sold,
      (SELECT COALESCE(SUM(l.returned), 0) FROM settlement_lines l JOIN settlements s ON s.id = l.settlement_id
       WHERE l.delivery_item_id = i.id AND s.canceled_at IS NULL) AS line_returned
    FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id`).all() as Record<string, number | string | null>[]
  for (const i of items) {
    expect([i.sale_qty, i.line_sold, i.line_returned]).toEqual([i.sold, i.sold, i.returned])
    if (i.canceled_at) expect([i.sold, i.returned]).toEqual([0, 0])
  }
  const sales = db.prepare(`
    SELECT v.person_id, v.qty, v.price_cents, v.cost_cents, v.commission_cents, v.canceled_at, i.price_cents AS item_price, i.cost_cents AS item_cost,
           i.commission_bp, s.canceled_at AS settlement_canceled
    FROM sale_lines v JOIN delivery_items i ON i.id = v.delivery_item_id JOIN settlements s ON s.id = v.settlement_id`).all() as {
      person_id: number; qty: number; price_cents: number; cost_cents: number; commission_cents: number; canceled_at: string | null
      item_price: number; item_cost: number; commission_bp: number; settlement_canceled: string | null
    }[]
  const owed = new Map<number, number>()
  for (const v of sales) {
    expect([v.price_cents, v.cost_cents, v.commission_cents, v.canceled_at !== null])
      .toEqual([v.item_price, v.item_cost, commissionOf(v.qty * v.item_price, v.commission_bp), v.settlement_canceled !== null])
    if (!v.canceled_at) owed.set(v.person_id, (owed.get(v.person_id) ?? 0) + v.qty * v.price_cents - v.commission_cents)
  }
  for (const id of db.prepare('SELECT id FROM people').pluck().all() as number[])
    expect(getBalance(db, id)).toBe((owed.get(id) ?? 0) - num('SELECT COALESCE(SUM(amount_cents), 0) FROM payments WHERE person_id = ? AND canceled_at IS NULL', id))
  expect(num('SELECT COUNT(*) FROM payments p JOIN settlements s ON s.id = p.settlement_id WHERE s.canceled_at IS NOT NULL AND p.canceled_at IS NULL')).toBe(0)
  expect(num('SELECT COUNT(*) FROM sale_lines v JOIN direct_sales d ON d.id = v.direct_sale_id WHERE (v.canceled_at IS NULL) <> (d.canceled_at IS NULL)')).toBe(0)
}

describe('entrega', () => {
  it('tira de casa e copia preço, custo e comissão daquele momento', async () => {
    const perfume = addProduct('Perfume', 10)
    const creme = addProduct('Creme', 5, 5_000, 1_500)
    const ana = addPerson('Ana')
    const d = await deliver(ana, [{ productId: perfume, qty: 3 }, { productId: creme, qty: 2, priceCents: 4_500, commissionBp: 2000 }], ago(3), addDays(now, 27))
    expect(d).toMatchObject({
      qty: 5, sold: 0, returned: 0, remaining: 5, valueCents: 39_000, canCancel: true, canceled: false,
      deliveredOn: ago(3), dueOn: addDays(now, 27), person: { id: ana, name: 'Ana' },
      items: [{ product: { name: 'Perfume' }, qty: 3, priceCents: 10_000, commissionBp: 3000 }, { qty: 2, priceCents: 4_500, commissionBp: 2000 }],
    })
    expect([stockOf(perfume), stockOf(creme)]).toEqual([7, 3])
    expect(lastActivity()).toBe('Entregou 5 produtos para Ana')

    db.prepare('UPDATE products SET price_cents = 99_999, cost_cents = 88_888').run()
    db.prepare('UPDATE people SET commission_bp = 0').run()
    expect(await ok('GET', `/deliveries/${d.id}`)).toEqual({ ...d, person: { ...d.person, commissionBp: 0 } })
    const s = await settle(ana, [{ productId: perfume, sold: 1, returned: 0 }])
    expect(s).toMatchObject({ totalCents: 10_000, commissionCents: 3_000, netCents: 7_000 })
    expect(db.prepare('SELECT cost_cents FROM sale_lines').pluck().get()).toBe(4_000)
    checkInvariants()
  })

  it('conta de uma vez tudo o que falta em casa e não grava nada', async () => {
    const a = addProduct('Perfume', 2)
    const b = addProduct('Creme')
    const c = addProduct('Batom', 9)
    const ana = addPerson('Ana')
    const one = await refused(409, 'not_enough_stock', 'POST', '/deliveries', { personId: ana, deliveredOn: now, items: [{ productId: c, qty: 1 }, { productId: a, qty: 3 }] })
    expect(one.message).toContain('Só há 2 de Perfume em casa.')
    const many = await refused(409, 'not_enough_stock', 'POST', '/deliveries',
      { personId: ana, deliveredOn: now, items: [{ productId: a, qty: 3 }, { productId: b, qty: 1 }, { productId: c, qty: 1 }] })
    expect(many.fields).toEqual({ [`items.${a}`]: 'Só há 2 de Perfume em casa.', [`items.${b}`]: 'Não há Creme em casa.' })
  })

  it('recusa arquivados, datas erradas e o que não existe', async () => {
    const perfume = addProduct('Perfume', 5)
    const antigo = addProduct('Antigo')
    const ana = addPerson('Ana')
    const bia = addPerson('Bia')
    archive('products', antigo)
    archive('people', bia)
    const items = [{ productId: perfume, qty: 1 }]
    const post = (body: object) => ['POST', '/deliveries', { personId: ana, deliveredOn: now, items, ...body }] as const
    expect((await refused(409, 'archived', ...post({ items: [{ productId: antigo, qty: 1 }] }))).message).toContain('Antigo está nos arquivados')
    expect((await refused(409, 'archived', ...post({ personId: bia }))).message).toContain('Bia está nos arquivados')
    expect((await refused(400, 'future_date', ...post({ deliveredOn: addDays(now, 1) }))).fields).toHaveProperty('deliveredOn')
    await refused(400, 'invalid', ...post({ dueOn: ago(1) }))
    await refused(400, 'invalid', ...post({ items: [] }))
    await refused(400, 'invalid', ...post({ items: [...items, ...items] }))
    await refused(400, 'invalid', ...post({ items: [{ productId: perfume, qty: 0 }] }))
    await refused(404, 'not_found', ...post({ personId: 999 }))
    await refused(404, 'not_found', ...post({ items: [{ productId: 999, qty: 1 }] }))
    await refused(404, 'not_found', 'GET', '/deliveries/999')
    await refused(404, 'not_found', 'POST', '/deliveries/999/cancel')
    await refused(404, 'not_found', 'GET', '/people/999/holding')
  })

  it('desfaz só enquanto nada foi vendido ou devolvido, e uma vez só', async () => {
    const perfume = addProduct('Perfume', 10)
    const ana = addPerson('Ana')
    const d = await deliver(ana, [{ productId: perfume, qty: 5 }])
    const s = await settle(ana, [{ productId: perfume, sold: 0, returned: 1 }])
    expect(await ok('GET', `/deliveries/${d.id}`)).toMatchObject({ canCancel: false, remaining: 4 })
    expect((await refused(409, 'already_settled', 'POST', `/deliveries/${d.id}/cancel`)).message).toContain('Desfaça o acerto')

    await ok('POST', `/settlements/${s.id}/cancel`)
    const undone = await ok<DeliveryDetail>('POST', `/deliveries/${d.id}/cancel`)
    expect(undone).toMatchObject({ canceled: true, canCancel: false, qty: 5, remaining: 0 })
    expect(stockOf(perfume)).toBe(10)
    expect(lastActivity()).toBe('Desfez a entrega de 5 produtos para Ana')
    const before = snapshot()
    expect(await ok('POST', `/deliveries/${d.id}/cancel`)).toEqual(undone)
    expect(snapshot()).toBe(before)
    expect(await ok('GET', `/people/${ana}/holding`)).toEqual([])
    checkInvariants()
  })
})

describe('acerto', () => {
  it('atravessa vários meses com os números sempre certos', async () => {
    const perfume = addProduct('Perfume', 12)
    const creme = addProduct('Creme', 5, 5_000, 1_500)
    const ana = addPerson('Ana')
    const d1 = await deliver(ana, [{ productId: perfume, qty: 5 }, { productId: creme, qty: 3 }], ago(150), ago(120))
    checkInvariants()

    db.prepare('UPDATE products SET price_cents = 12_000, cost_cents = 5_000 WHERE id = ?').run(perfume)
    db.prepare('UPDATE people SET commission_bp = 2500 WHERE id = ?').run(ana)
    const d2 = await deliver(ana, [{ productId: perfume, qty: 4 }], ago(130), ago(100))
    checkInvariants()

    const s1 = await settle(ana, [{ productId: perfume, sold: 6, returned: 1 }, { productId: creme, sold: 1, returned: 0 }], ago(120),
      { payment: { amountCents: 40_000, method: 'pix' }, nextDueOn: ago(90), note: 'Feira' })
    expect(s1).toMatchObject({
      settledOn: ago(120), note: 'Feira', sold: 7, returned: 1, totalCents: 67_000, commissionCents: 19_500, netCents: 47_500, paidCents: 40_000,
      stillHolding: 4, balanceCents: 7_500, canCancel: true, canceled: false,
      lines: [
        { product: { name: 'Perfume' }, sold: 6, returned: 1, totalCents: 62_000, commissionCents: 18_000 },
        { product: { name: 'Creme' }, sold: 1, returned: 0, totalCents: 5_000, commissionCents: 1_500 },
      ],
      payments: [{ personId: ana, settlementId: s1.id, paidOn: ago(120), amountCents: 40_000, method: 'pix', canceled: false }],
    })
    expect(lastActivity()).toBe('Fez o acerto de Ana: 7 vendidos, 1 devolvido')
    expect(stockOf(perfume)).toBe(4)
    for (const d of [d1, d2]) expect((await ok<DeliveryDetail>('GET', `/deliveries/${d.id}`)).dueOn).toBe(ago(90))
    checkInvariants()

    const s2 = await settle(ana, [{ productId: perfume, sold: 1, returned: 1 }, { productId: creme, sold: 2, returned: 0 }], ago(90))
    expect(s2).toMatchObject({ totalCents: 22_000, commissionCents: 6_000, netCents: 16_000, stillHolding: 0, balanceCents: 23_500 })
    checkInvariants()

    const pay = await ok<Payment>('POST', '/payments', { personId: ana, paidOn: ago(60), amountCents: 12_000, method: 'dinheiro' })
    expect(lastActivity()).toBe('Ana pagou R$ 120,00')
    expect(getBalance(db, ana)).toBe(11_500)

    const undone = await ok<SettlementDetail>('POST', `/settlements/${s1.id}/cancel`)
    expect(undone).toMatchObject({
      canceled: true, canCancel: false, sold: 7, returned: 1, totalCents: 67_000, paidCents: 0, stillHolding: 8, balanceCents: 4_000,
      payments: [{ canceled: true }],
    })
    expect(lastActivity()).toBe('Desfez o acerto de Ana: 7 vendidos, 1 devolvido')
    checkInvariants()
    const before = snapshot()
    expect(await ok('POST', `/settlements/${s1.id}/cancel`)).toEqual(undone)
    expect(snapshot()).toBe(before)
    expect(await ok<HoldingLine[]>('GET', `/people/${ana}/holding`)).toMatchObject([
      { product: { id: creme }, qty: 1, since: ago(150) },
      { product: { id: perfume }, qty: 7, items: [{ remaining: 5, priceCents: 10_000 }, { remaining: 2, priceCents: 12_000 }] },
    ])

    const s3 = await settle(ana, [{ productId: perfume, sold: 7, returned: 0 }, { productId: creme, sold: 0, returned: 1 }], ago(30),
      { payment: { amountCents: 70_000, method: 'cartao' }, nextDueOn: addDays(now, 10) })
    expect(s3).toMatchObject({ totalCents: 74_000, commissionCents: 21_000, netCents: 53_000, stillHolding: 0, balanceCents: -13_000 })
    // O acerto que tinha mudado a data foi desfeito, então vale a combinada na entrega.
    expect((await ok<DeliveryDetail>('GET', `/deliveries/${d1.id}`)).dueOn).toBe(ago(120))
    checkInvariants()

    await ok('POST', `/payments/${pay.id}/cancel`)
    expect(getBalance(db, ana)).toBe(-1_000)
    await ok('POST', `/settlements/${s3.id}/cancel`)
    await ok('POST', `/settlements/${s2.id}/cancel`)
    await ok('POST', `/deliveries/${d2.id}/cancel`)
    await ok('POST', `/deliveries/${d1.id}/cancel`)
    expect([getBalance(db, ana), stockOf(perfume), stockOf(creme)]).toEqual([0, 12, 5])
    checkInvariants()
  })

  it('recusa o que passa do que está com a pessoa, dizendo cada produto', async () => {
    const perfume = addProduct('Perfume', 5)
    const creme = addProduct('Creme', 5)
    const ana = addPerson('Ana')
    await deliver(ana, [{ productId: perfume, qty: 2 }])
    const e = await refused(409, 'more_than_held', 'POST', '/settlements', {
      personId: ana, settledOn: now, lines: [{ productId: perfume, sold: 2, returned: 1 }, { productId: creme, sold: 1, returned: 0 }],
    })
    expect(e.fields).toEqual({ [`lines.${perfume}`]: 'Ana só tem 2 de Perfume.', [`lines.${creme}`]: 'Ana não tem Creme agora.' })
  })

  it('recusa datas e dados que não fazem sentido', async () => {
    const perfume = addProduct('Perfume', 5)
    const creme = addProduct('Creme', 5)
    const ana = addPerson('Ana')
    await deliver(ana, [{ productId: perfume, qty: 2 }], ago(20))
    await deliver(ana, [{ productId: creme, qty: 2 }], ago(10))
    const post = (body: object) => ['POST', '/settlements', { personId: ana, settledOn: ago(15), lines: [{ productId: perfume, sold: 1, returned: 0 }], ...body }] as const
    await refused(400, 'future_date', ...post({ settledOn: addDays(now, 1) }))
    const early = await refused(400, 'before_delivery', ...post({ settledOn: ago(21) }))
    expect(early.fields?.settledOn).toContain(`Perfume foi entregue em ${formatDay(ago(20))}`)
    await refused(400, 'before_delivery', ...post({ lines: [{ productId: perfume, sold: 1, returned: 0 }, { productId: creme, sold: 1, returned: 0 }] }))
    await refused(400, 'invalid', ...post({ nextDueOn: ago(16) }))
    await refused(400, 'invalid', ...post({ lines: [{ productId: perfume, sold: 0, returned: 0 }] }))
    await refused(400, 'invalid', ...post({ lines: [] }))
    await refused(400, 'invalid', ...post({ payment: { amountCents: 0, method: 'pix' } }))
    await refused(404, 'not_found', ...post({ personId: 999 }))
    await refused(404, 'not_found', ...post({ lines: [{ productId: 999, sold: 1, returned: 0 }] }))
    await refused(404, 'not_found', 'GET', '/settlements/999')
    await refused(404, 'not_found', 'POST', '/settlements/999/cancel')
    expect(await settle(ana, [{ productId: perfume, sold: 1, returned: 0 }, { productId: creme, sold: 0, returned: 0 }], ago(20))).toMatchObject({ sold: 1 })
  })

  it('desfazer devolve a data combinada antes, a não ser que outra tenha sido combinada depois', async () => {
    const product = addProduct('Kaiak', 10)
    const ana = addPerson('Ana')
    const { id } = await deliver(ana, [{ productId: product, qty: 6 }], ago(20), addDays(now, 5))
    const dueOn = async () => (await ok<DeliveryDetail>('GET', `/deliveries/${id}`)).dueOn
    const first = await settle(ana, [{ productId: product, sold: 1, returned: 0 }], ago(2), { nextDueOn: addDays(now, 15) })
    expect(await dueOn()).toBe(addDays(now, 15))
    const second = await settle(ana, [{ productId: product, sold: 1, returned: 0 }], now, { nextDueOn: addDays(now, 30) })
    await ok('POST', `/settlements/${first.id}/cancel`)
    expect(await dueOn()).toBe(addDays(now, 30))
    await ok('POST', `/settlements/${second.id}/cancel`)
    expect(await dueOn()).toBe(addDays(now, 15))
  })

  it('não desfaz quando o que voltou já saiu de casa, nem com arquivado no meio', async () => {
    const perfume = addProduct('Perfume', 3)
    const ana = addPerson('Ana')
    const bia = addPerson('Bia')
    await deliver(ana, [{ productId: perfume, qty: 3 }])
    const s = await settle(ana, [{ productId: perfume, sold: 1, returned: 2 }], now, { payment: { amountCents: 7_000, method: 'pix' } })
    const d = await deliver(bia, [{ productId: perfume, qty: 1 }])
    expect(await ok('GET', `/settlements/${s.id}`)).toMatchObject({ canCancel: false })
    const e = await refused(409, 'cannot_cancel', 'POST', `/settlements/${s.id}/cancel`)
    expect(e.message).toContain('Perfume (voltaram 2, em casa há 1)')

    await ok('POST', `/deliveries/${d.id}/cancel`)
    for (const [table, id] of [['people', ana], ['products', perfume]] as const) {
      archive(table, id)
      expect((await refused(409, 'cannot_cancel', 'POST', `/settlements/${s.id}/cancel`)).message).toContain('nos arquivados')
      db.prepare(`UPDATE ${table} SET archived_at = NULL`).run()
    }
    expect(await ok('GET', `/settlements/${s.id}`)).toMatchObject({ canCancel: true })
    await ok('POST', `/settlements/${s.id}/cancel`)
    checkInvariants()
  })
})

describe('mudar só a data', () => {
  const dueOn = async (id: number) => (await ok<DeliveryDetail>('GET', `/deliveries/${id}`)).dueOn

  it('muda tudo o que ainda está com a pessoa, e só isso', async () => {
    const product = addProduct('Kaiak', 20)
    const ana = addPerson('Ana')
    const bia = addPerson('Bia')
    const closed = await deliver(ana, [{ productId: product, qty: 2 }], ago(30), ago(10))
    await settle(ana, [{ productId: product, sold: 1, returned: 1 }], ago(9))
    const late = await deliver(ana, [{ productId: product, qty: 3 }], ago(8), ago(1))
    const noDay = await deliver(ana, [{ productId: product, qty: 1 }], ago(2))
    const undone = await deliver(ana, [{ productId: product, qty: 1 }], now, addDays(now, 3))
    await ok('POST', `/deliveries/${undone.id}/cancel`)
    const other = await deliver(bia, [{ productId: product, qty: 1 }], now, addDays(now, 4))
    const stock = stockOf(product)

    const target = addDays(now, 15)
    const holding = await ok<HoldingLine[]>('POST', `/people/${ana}/due`, { dueOn: target })
    expect(holding).toMatchObject([{ qty: 4, dueOn: target }])
    expect([await dueOn(late.id), await dueOn(noDay.id)]).toEqual([target, target])
    expect([await dueOn(closed.id), await dueOn(undone.id), await dueOn(other.id)]).toEqual([ago(10), addDays(now, 3), addDays(now, 4)])
    expect(await ok('GET', `/people/${ana}`)).toMatchObject({ itemsOut: 4, nextDueOn: target, overdue: false })
    expect(stockOf(product)).toBe(stock)
    expect(lastActivity()).toBe(`Combinou o acerto com Ana para ${formatDayLong(target)}`)
    checkInvariants()

    await ok('POST', `/people/${ana}/due`, { dueOn: now })
    expect(await dueOn(late.id)).toBe(now)
  })

  it('desfazer um acerto anterior não passa por cima da data nova, nem quando ela é igual à que ele deixou', async () => {
    const product = addProduct('Kaiak', 10)
    const ana = addPerson('Ana')
    const { id } = await deliver(ana, [{ productId: product, qty: 6 }], ago(20), addDays(now, 5))
    const first = await settle(ana, [{ productId: product, sold: 1, returned: 0 }], ago(2), { nextDueOn: addDays(now, 15) })
    const second = await settle(ana, [{ productId: product, sold: 1, returned: 0 }], now, { nextDueOn: addDays(now, 30) })

    await ok('POST', `/people/${ana}/due`, { dueOn: addDays(now, 7) })
    await ok('POST', `/settlements/${second.id}/cancel`)
    expect(await dueOn(id)).toBe(addDays(now, 7))

    await ok('POST', `/people/${ana}/due`, { dueOn: addDays(now, 15) })
    await ok('POST', `/settlements/${first.id}/cancel`)
    expect(await dueOn(id)).toBe(addDays(now, 15))
  })

  it('um acerto feito depois ainda volta para a data combinada aqui', async () => {
    const product = addProduct('Kaiak', 10)
    const ana = addPerson('Ana')
    const { id } = await deliver(ana, [{ productId: product, qty: 6 }], ago(20), addDays(now, 5))
    await ok('POST', `/people/${ana}/due`, { dueOn: addDays(now, 7) })
    const later = await settle(ana, [{ productId: product, sold: 1, returned: 0 }], now, { nextDueOn: addDays(now, 30) })
    await ok('POST', `/settlements/${later.id}/cancel`)
    expect(await dueOn(id)).toBe(addDays(now, 7))
  })

  it('recusa dia que passou, data faltando ou errada, e quem não tem produto', async () => {
    const product = addProduct('Kaiak', 5)
    const ana = addPerson('Ana')
    const empty = await refused(409, 'nothing_held', 'POST', `/people/${ana}/due`, { dueOn: addDays(now, 7) })
    expect(empty.message).toContain('Ana não está com nenhum produto')
    const { id } = await deliver(ana, [{ productId: product, qty: 2 }], now, addDays(now, 5))
    expect((await refused(400, 'past_date', 'POST', `/people/${ana}/due`, { dueOn: ago(1) })).fields).toHaveProperty('dueOn')
    expect((await refused(400, 'invalid', 'POST', `/people/${ana}/due`, {})).message).toBe('Escolha a nova data.')
    for (const dueOn of [null, '', '2027-02-30', '10/01/2027']) await refused(400, 'invalid', 'POST', `/people/${ana}/due`, { dueOn })
    await refused(404, 'not_found', 'POST', '/people/999/due', { dueOn: addDays(now, 7) })
    expect(await dueOn(id)).toBe(addDays(now, 5))
  })

  it('clique duplo com a mesma chave anota uma vez só', async () => {
    const product = addProduct('Kaiak', 5)
    const ana = addPerson('Ana')
    await deliver(ana, [{ productId: product, qty: 2 }])
    const twice = () => ok('POST', `/people/${ana}/due`, { dueOn: addDays(now, 7) }, { 'idempotency-key': 'mesma' })
    expect(await twice()).toEqual(await twice())
    expect(db.prepare("SELECT COUNT(*) FROM activity WHERE kind = 'due.change'").pluck().get()).toBe(1)
  })
})

describe('pagamento', () => {
  it('pode ser parcial ou maior, e desfazer volta o saldo', async () => {
    const ana = addPerson('Ana')
    const p = await ok<Payment>('POST', '/payments', { personId: ana, paidOn: ago(1), amountCents: 5_000, method: 'pix', note: 'adiantado' })
    expect(p).toEqual({ id: p.id, personId: ana, settlementId: null, paidOn: ago(1), amountCents: 5_000, method: 'pix', note: 'adiantado', canceled: false })
    expect(getBalance(db, ana)).toBe(-5_000)
    const undone = await ok<Payment>('POST', `/payments/${p.id}/cancel`)
    expect(undone).toEqual({ ...p, canceled: true })
    expect(lastActivity()).toBe('Desfez o pagamento de R$ 50,00 de Ana')
    const before = snapshot()
    expect(await ok('POST', `/payments/${p.id}/cancel`)).toEqual(undone)
    expect(snapshot()).toBe(before)
    expect(getBalance(db, ana)).toBe(0)
  })

  it('recusa valor zero, data futura, pessoa arquivada e o que não existe', async () => {
    const ana = addPerson('Ana')
    const p = await ok<Payment>('POST', '/payments', { personId: ana, paidOn: now, amountCents: 100, method: 'pix' })
    const post = (body: object) => ['POST', '/payments', { personId: ana, paidOn: now, amountCents: 100, method: 'pix', ...body }] as const
    await refused(400, 'invalid', ...post({ amountCents: 0 }))
    await refused(400, 'future_date', ...post({ paidOn: addDays(now, 1) }))
    await refused(404, 'not_found', ...post({ personId: 999 }))
    await refused(404, 'not_found', 'POST', '/payments/999/cancel')
    archive('people', ana)
    await refused(409, 'archived', ...post({}))
    await refused(409, 'archived', 'POST', `/payments/${p.id}/cancel`)
  })
})

it('clique duplo com a mesma chave grava uma vez só', async () => {
  const perfume = addProduct('Perfume', 20)
  const ana = addPerson('Ana')
  const calls: [string, () => object][] = [
    ['/deliveries', () => ({ personId: ana, deliveredOn: now, items: [{ productId: perfume, qty: 6 }] })],
    ['/settlements', () => ({ personId: ana, settledOn: now, lines: [{ productId: perfume, sold: 2, returned: 1 }], payment: { amountCents: 500, method: 'pix' } })],
    ['/payments', () => ({ personId: ana, paidOn: now, amountCents: 700, method: 'pix' })],
    ['/direct-sales', () => ({ soldOn: now, items: [{ productId: perfume, qty: 2 }] })],
    ['/settlements/1/cancel', () => ({})],
    ['/deliveries/1/cancel', () => ({})],
  ]
  for (const [path, body] of calls) {
    const headers = { 'idempotency-key': 'toque-1' }
    const [first, second] = await Promise.all([ok('POST', path, body(), headers), ok('POST', path, body(), headers)])
    expect(second).toEqual(first)
    checkInvariants()
  }
  const count = (table: string) => db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get()
  expect(['deliveries', 'settlements', 'payments', 'direct_sales', 'activity'].map(count)).toEqual([1, 1, 2, 1, 6])
  expect(stockOf(perfume)).toBe(18)
  await ok('POST', '/payments', calls[2]![1](), { 'idempotency-key': 'toque-2' })
  expect(count('payments')).toBe(3)
})

it('aguenta 300 operações embaralhadas, válidas e inválidas', async () => {
  let seed = 20261222
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1))
  const pick = <T>(list: T[]) => list[int(0, list.length - 1)]!
  const productIds = [addProduct('Perfume', 30, 12_990, 5_555), addProduct('Creme', 20, 3_333, 1_111), addProduct('Batom', 10, 2_490, 0), addProduct('Kit', 0, 25_000, 9_000)]
  const people = [addPerson('Ana', 3333), addPerson('Bia', 2500), addPerson('Caio', 0)]
  const some = () => productIds.filter(() => random() < 0.5)
  const anyId = (table: string) => pick([...db.prepare(`SELECT id FROM ${table}`).pluck().all() as number[], 9_999])
  const stock = (id: number) => stockOf(id) as number

  /** Cada operação devolve o pedido e se ele deve ser aceito, calculado antes de enviar. */
  const operations: (() => { path: string; body: object; valid: boolean })[] = [
    () => {
      const items = some().map((productId) => ({ productId, qty: int(1, 8), ...(random() < 0.3 ? { priceCents: int(0, 20_000), commissionBp: int(0, 10_000) } : {}) }))
      const deliveredOn = ago(int(-1, 60))
      return {
        path: '/deliveries', body: { personId: pick(people), deliveredOn, items },
        valid: items.length > 0 && deliveredOn <= now && items.every((i) => i.qty <= stock(i.productId)),
      }
    },
    () => {
      const personId = pick(people)
      const holding = getHolding(db, personId)
      const settledOn = ago(pick([0, 0, 0, 0, 20]))
      const lines = holding.filter(() => random() < 0.7).map((h) => {
        const sold = int(0, h.qty)
        return { productId: h.product.id, sold, returned: int(0, h.qty - sold + (random() < 0.1 ? 2 : 0)) }
      })
      const used = lines.filter((l) => l.sold + l.returned > 0)
      const held = (id: number) => holding.find((h) => h.product.id === id)!
      return {
        path: '/settlements',
        body: {
          personId, settledOn, lines, nextDueOn: random() < 0.5 ? addDays(now, int(1, 30)) : null,
          payment: random() < 0.5 ? { amountCents: int(1, 50_000), method: 'pix' } : null,
        },
        valid: used.length > 0 && used.every((l) => l.sold + l.returned <= held(l.productId).qty && held(l.productId).since <= settledOn),
      }
    },
    () => {
      const amountCents = int(0, 20) * 1_000
      return { path: '/payments', body: { personId: pick(people), paidOn: ago(int(0, 5)), amountCents, method: 'dinheiro' }, valid: amountCents > 0 }
    },
    () => {
      const items = some().map((productId) => ({ productId, qty: int(1, 4) }))
      return { path: '/direct-sales', body: { soldOn: now, items }, valid: items.length > 0 && items.every((i) => i.qty <= stock(i.productId)) }
    },
    () => {
      const id = anyId('deliveries')
      const used = db.prepare('SELECT SUM(sold + returned) FROM delivery_items WHERE delivery_id = ?').pluck().get(id)
      return { path: `/deliveries/${id}/cancel`, body: {}, valid: used === 0 }
    },
    () => {
      const id = anyId('settlements')
      const canceled = db.prepare('SELECT canceled_at IS NOT NULL FROM settlements WHERE id = ?').pluck().get(id) as number | undefined
      const back = db.prepare('SELECT product_id AS id, SUM(returned) AS qty FROM settlement_lines WHERE settlement_id = ? GROUP BY product_id').all(id) as { id: number; qty: number }[]
      return { path: `/settlements/${id}/cancel`, body: {}, valid: canceled === 1 || (canceled === 0 && back.every((b) => b.qty <= stock(b.id))) }
    },
    () => { const id = anyId('payments'); return { path: `/payments/${id}/cancel`, body: {}, valid: id !== 9_999 } },
    () => { const id = anyId('direct_sales'); return { path: `/direct-sales/${id}/cancel`, body: {}, valid: id !== 9_999 } },
  ]
  const seen = { valid: 0, invalid: 0 }
  for (let step = 0; step < 300; step++) {
    if (random() < 0.2) {
      const productId = pick(productIds)
      const lose = random() < 0.4 && stock(productId) > 0
      moveStock(db, { productId, qty: lose ? -1 : int(1, 12), kind: lose ? 'perda' : 'entrada', userId: t.userId })
    }
    const op = pick(operations)()
    const before = snapshot()
    const res = await t.api('POST', op.path, op.body)
    const label = `passo ${step}: ${op.path} ${JSON.stringify(op.body)} -> ${JSON.stringify(res.body)}`
    if (op.valid) expect(res.status, label).toBe(200)
    else {
      expect([400, 404, 409], label).toContain(res.status)
      expect(snapshot(), label).toBe(before)
    }
    seen[op.valid ? 'valid' : 'invalid']++
    checkInvariants()
  }
  expect(seen.valid).toBeGreaterThan(100)
  expect(seen.invalid).toBeGreaterThan(50)

  for (const id of db.prepare('SELECT id FROM settlements').pluck().all() as number[]) {
    const s = await ok<SettlementDetail>('GET', `/settlements/${id}`)
    expect(s.netCents).toBe(db.prepare('SELECT COALESCE(SUM(qty * price_cents - commission_cents), 0) FROM sale_lines WHERE settlement_id = ?').pluck().get(id))
    expect(s.balanceCents).toBe(getBalance(db, s.person.id))
    expect(s.stillHolding).toBe(getHolding(db, s.person.id).reduce((n, h) => n + h.qty, 0))
  }
})
