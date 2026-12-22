import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, today } from '../../shared/dates'
import { nowIso } from '../lib/http'
import { testApp } from '../testing'
import { getBalance, getHolding, getPerson } from './people'

let t: ReturnType<typeof testApp>
beforeEach(() => { t = testApp() })

const insert = (sql: string, ...values: unknown[]) => Number(t.db.prepare(sql).run(...values).lastInsertRowid)
const create = async (name = 'Ana', o: object = {}) => {
  const r = await t.api('POST', '/people', { name, commissionBp: 3000, ...o })
  expect(r.status).toBe(200)
  return r.body
}
const product = (name: string) =>
  insert('INSERT INTO products (name, price_cents, created_at, updated_at) VALUES (?, 10000, ?, ?)', name, nowIso(), nowIso())

function deliver(personId: number, on: string, dueOn: string | null, items: { productId: number; qty: number; sold?: number; returned?: number; price?: number }[], canceled = false) {
  const id = insert('INSERT INTO deliveries (person_id, delivered_on, due_on, canceled_at, created_at) VALUES (?, ?, ?, ?, ?)',
    personId, on, dueOn, canceled ? nowIso() : null, nowIso())
  const itemIds = items.map((i) => insert(`INSERT INTO delivery_items (delivery_id, product_id, qty, price_cents, cost_cents, commission_bp, sold, returned)
    VALUES (?, ?, ?, ?, 5000, 3000, ?, ?)`, id, i.productId, i.qty, i.price ?? 10_000, i.sold ?? 0, i.returned ?? 0))
  return { id, itemIds }
}
function settle(personId: number, on: string, itemId: number, productId: number, sold: number, returned: number, canceled = false) {
  const at = canceled ? nowIso() : null
  const id = insert('INSERT INTO settlements (person_id, settled_on, canceled_at, created_at) VALUES (?, ?, ?, ?)', personId, on, at, nowIso())
  insert('INSERT INTO settlement_lines (settlement_id, delivery_item_id, product_id, sold, returned) VALUES (?, ?, ?, ?, ?)', id, itemId, productId, sold, returned)
  if (sold) insert(`INSERT INTO sale_lines (source, settlement_id, person_id, product_id, sold_on, qty, price_cents, cost_cents, commission_cents, canceled_at, created_at)
    VALUES ('acerto', ?, ?, ?, ?, ?, 10000, 5000, ?, ?, ?)`, id, personId, productId, on, sold, sold * 3000, at, nowIso())
  return id
}
const pay = (personId: number, on: string, cents: number, settlementId: number | null = null, canceled = false) =>
  insert(`INSERT INTO payments (person_id, settlement_id, paid_on, amount_cents, method, canceled_at, created_at) VALUES (?, ?, ?, ?, 'pix', ?, ?)`,
    personId, settlementId, on, cents, canceled ? nowIso() : null, nowIso())

describe('cadastro', () => {
  it('cria, muda só o enviado e registra no histórico', async () => {
    const p = await create('Ana', { phone: ' 31 99999-0000 ', city: '' })
    expect(p).toMatchObject({ name: 'Ana', phone: '31 99999-0000', city: null, commissionBp: 3000, archived: false })
    expect((await t.api('PATCH', `/people/${p.id}`, { city: 'Contagem', phone: '' })).body).toMatchObject({ name: 'Ana', phone: null, city: 'Contagem', commissionBp: 3000 })
    expect(t.db.prepare('SELECT summary, ref_type, ref_id FROM activity ORDER BY id').all()).toEqual([
      { summary: 'Cadastrou Ana', ref_type: 'person', ref_id: p.id }, { summary: 'Mudou os dados de Ana', ref_type: 'person', ref_id: p.id },
    ])
  })

  it('responde 404 para pessoa que não existe', async () => {
    expect(await t.api('GET', '/people/99')).toMatchObject({ status: 404, body: { error: { message: 'Esta pessoa não foi encontrada. Volte e tente de novo.' } } })
    expect((await t.api('PATCH', '/people/99', {})).status).toBe(404)
    expect(() => getPerson(t.db, 99)).toThrow()
  })
})

describe('lista', () => {
  it('ordena com acentos e devolve zeros para quem não tem nada', async () => {
    for (const name of ['Zélia', 'Érica', 'bruna', 'Ana']) await create(name)
    const { body } = await t.api('GET', '/people')
    expect(body.map((p: { name: string }) => p.name)).toEqual(['Ana', 'bruna', 'Érica', 'Zélia'])
    expect(body[0]).toMatchObject({ itemsOut: 0, valueOutCents: 0, balanceCents: 0, soldTotal: 0, nextDueOn: null, overdue: false, lastSettledOn: null })
  })

  it('calcula produtos, valor, saldo, próximo acerto e atraso', async () => {
    const a = product('Lily')
    const [ana, bia] = [await create('Ana'), await create('Bia')]
    const past = addDays(today(), -1)
    const first = deliver(ana.id, '2026-01-01', '2026-01-15', [{ productId: a, qty: 4, sold: 3, returned: 1 }])
    deliver(ana.id, '2026-02-01', past, [{ productId: a, qty: 5, returned: 1, price: 12_000 }])
    deliver(ana.id, '2026-03-01', '2026-01-02', [{ productId: a, qty: 9 }], true)
    deliver(bia.id, '2026-02-01', today(), [{ productId: a, qty: 1 }])
    const s = settle(ana.id, '2026-02-10', first.itemIds[0]!, a, 3, 1)
    settle(ana.id, '2026-03-10', first.itemIds[0]!, a, 2, 0, true)
    pay(ana.id, '2026-02-10', 10_000, s)
    pay(ana.id, '2026-02-11', 5_000, null, true)
    const { body } = await t.api('GET', '/people')
    expect(body[0]).toMatchObject({
      itemsOut: 4, valueOutCents: 48_000, balanceCents: 3 * 7_000 - 10_000, soldTotal: 3, nextDueOn: past, overdue: true, lastSettledOn: '2026-02-10',
    })
    expect(body[1]).toMatchObject({ itemsOut: 1, nextDueOn: today(), overdue: false, balanceCents: 0 })
    expect(getBalance(t.db, ana.id)).toBe(11_000)
  })
})

it('getHolding soma as entregas por produto, da mais antiga para a mais nova', async () => {
  const [z, a] = [product('Zaad'), product('Água')]
  const ana = await create()
  deliver(ana.id, '2026-02-01', '2026-03-01', [{ productId: z, qty: 2, price: 12_000 }])
  const old = deliver(ana.id, '2026-01-01', '2026-04-01', [{ productId: z, qty: 3, sold: 1 }, { productId: a, qty: 1, returned: 1 }])
  deliver(ana.id, '2026-01-05', null, [{ productId: a, qty: 1 }])
  const lines = getHolding(t.db, ana.id)
  expect(lines.map((l) => l.product.name)).toEqual(['Água', 'Zaad'])
  expect(lines[0]).toMatchObject({ qty: 1, dueOn: null, since: '2026-01-05' })
  expect(lines[1]).toMatchObject({ qty: 4, valueCents: 44_000, since: '2026-01-01', dueOn: '2026-03-01' })
  expect(lines[1]!.items).toMatchObject([
    { deliveryItemId: old.itemIds[0], deliveredOn: '2026-01-01', remaining: 2, priceCents: 10_000, commissionBp: 3000 }, { remaining: 2, priceCents: 12_000 },
  ])
})

it('o detalhe traz entregas, acertos e pagamentos, mais recentes primeiro', async () => {
  const a = product('Lily')
  const ana = await create()
  const d1 = deliver(ana.id, '2026-01-01', null, [{ productId: a, qty: 4, sold: 3, returned: 1 }])
  const d2 = deliver(ana.id, '2026-02-01', '2026-03-01', [{ productId: a, qty: 2 }], true)
  const d3 = deliver(ana.id, '2026-02-01', '2026-03-01', [{ productId: a, qty: 2 }])
  const s1 = settle(ana.id, '2026-01-10', d1.itemIds[0]!, a, 3, 1)
  const s2 = settle(ana.id, '2026-01-20', d1.itemIds[0]!, a, 1, 0, true)
  const p1 = pay(ana.id, '2026-01-10', 10_000, s1)
  const p2 = pay(ana.id, '2026-01-25', 4_000)
  const p3 = pay(ana.id, '2026-01-20', 7_000, s2, true)
  const { body } = await t.api('GET', `/people/${ana.id}`)
  expect(body).toMatchObject({ name: 'Ana', itemsOut: 2, balanceCents: 7_000, revenueCents: 30_000, commissionCents: 9_000 })
  expect(body.holding).toHaveLength(1)
  expect(body.deliveries).toMatchObject([
    { id: d3.id, canceled: false, remaining: 2 }, { id: d2.id, canceled: true },
    { id: d1.id, qty: 4, sold: 3, returned: 1, remaining: 0, valueCents: 40_000, dueOn: null },
  ])
  expect(body.settlements).toEqual([
    { id: s2, settledOn: '2026-01-20', sold: 1, returned: 0, totalCents: 10_000, commissionCents: 3_000, netCents: 7_000, paidCents: 0, canceled: true },
    { id: s1, settledOn: '2026-01-10', sold: 3, returned: 1, totalCents: 30_000, commissionCents: 9_000, netCents: 21_000, paidCents: 10_000, canceled: false },
  ])
  expect(body.payments.map((p: { id: number }) => p.id)).toEqual([p2, p3, p1])
  expect(body.payments[1]).toMatchObject({ personId: ana.id, settlementId: s2, amountCents: 7_000, method: 'pix', canceled: true })
})

describe('arquivar', () => {
  const archive = (id: number) => t.api('POST', `/people/${id}/archive`)

  it('recusa com produto ou saldo diferente de zero', async () => {
    const a = product('Lily')
    const [ana, bia, cris] = [await create('Ana'), await create('Bia'), await create('Cris')]
    deliver(ana.id, '2026-01-01', null, [{ productId: a, qty: 1 }])
    expect(await archive(ana.id)).toMatchObject({ status: 409, body: { error: { message: 'Ana ainda está com 1 produto. Faça o acerto antes de arquivar.' } } })
    const d = deliver(bia.id, '2026-01-01', null, [{ productId: a, qty: 1, sold: 1 }])
    settle(bia.id, '2026-01-10', d.itemIds[0]!, a, 1, 0)
    expect((await archive(bia.id)).body.error.message).toMatch(/^Falta receber R\$\s70,00 de Bia/)
    pay(bia.id, '2026-01-10', 7_000)
    expect((await archive(bia.id)).status).toBe(200)
    pay(cris.id, '2026-01-10', 500)
    expect((await archive(cris.id)).body.error.message).toMatch(/pagou R\$\s5,00 a mais/)
  })

  it('arquiva, sai da lista e volta', async () => {
    const ana = await create()
    expect((await archive(ana.id)).body.archived).toBe(true)
    expect((await t.api('GET', '/people')).body).toEqual([])
    expect((await t.api('GET', '/people?status=archived')).body).toMatchObject([{ id: ana.id, archived: true }])
    expect((await t.api('POST', `/people/${ana.id}/restore`)).body.archived).toBe(false)
    expect((await t.api('GET', '/people')).body).toHaveLength(1)
  })
})
