import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, today } from '../../shared/dates'
import type { Sale, SalesPage, SettlementDetail } from '../../shared/types'
import type { DB } from '../db/client'
import { nowIso } from '../lib/http'
import { moveStock } from '../lib/stock'
import { testApp } from '../testing'

const now = today()
const ago = (days: number) => addDays(now, -days)

let t: ReturnType<typeof testApp>
let db: DB
let perfume: number, creme: number, ana: number, bia: number
beforeEach(() => {
  t = testApp()
  db = t.db
  const addProduct = (name: string, priceCents: number, costCents: number) => {
    const id = Number(db.prepare('INSERT INTO products (name, price_cents, cost_cents, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(name, priceCents, costCents, nowIso(), nowIso()).lastInsertRowid)
    moveStock(db, { productId: id, qty: 100, kind: 'inicial', userId: t.userId })
    return id
  }
  const addPerson = (name: string) => Number(db.prepare('INSERT INTO people (name, commission_bp, created_at, updated_at) VALUES (?, 3000, ?, ?)')
    .run(name, nowIso(), nowIso()).lastInsertRowid)
  perfume = addProduct('Perfume', 10_000, 4_000)
  creme = addProduct('Creme', 5_000, 1_500)
  ana = addPerson('Ana')
  bia = addPerson('Bia')
})

async function ok<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await t.api(method, path, body)
  expect(res, `${method} ${path}`).toMatchObject({ status: 200 })
  return res.body as T
}
const sell = (items: { productId: number; qty: number; priceCents?: number }[], soldOn = now, extra: object = {}) =>
  ok<Sale>('POST', '/direct-sales', { soldOn, items, ...extra })
const deliver = (personId: number, items: { productId: number; qty: number }[], deliveredOn: string) =>
  ok('POST', '/deliveries', { personId, deliveredOn, items })
const settle = (personId: number, lines: { productId: number; sold: number; returned: number }[], settledOn = now) =>
  ok<SettlementDetail>('POST', '/settlements', { personId, settledOn, lines })
const list = (query = '') => ok<SalesPage>('GET', `/sales${query}`)
const stockOf = (id: number) => db.prepare('SELECT stock FROM products WHERE id = ?').pluck().get(id)
const lastActivity = () => db.prepare('SELECT summary FROM activity ORDER BY id DESC LIMIT 1').pluck().get()

describe('venda minha', () => {
  it('tira de casa, guarda preço e custo do dia e desfazer devolve', async () => {
    const sale = await sell([{ productId: perfume, qty: 1 }, { productId: creme, qty: 1, priceCents: 4_000 }], ago(2), { customerName: 'Carla', method: 'dinheiro' })
    expect(sale).toEqual({
      key: `direta-${sale.refId}`, source: 'direta', refId: sale.refId, soldOn: ago(2), person: null, customerName: 'Carla', canceled: false,
      method: 'dinheiro', note: null,
      items: [
        { product: { id: perfume, name: 'Perfume', brand: null, photoUrl: null }, qty: 1, priceCents: 10_000, totalCents: 10_000 },
        { product: { id: creme, name: 'Creme', brand: null, photoUrl: null }, qty: 1, priceCents: 4_000, totalCents: 4_000 },
      ],
      qty: 2, totalCents: 14_000, commissionCents: 0, netCents: 14_000, profitCents: 8_500,
    })
    expect(lastActivity()).toBe('Vendeu 2 produtos para Carla')
    expect([stockOf(perfume), stockOf(creme)]).toEqual([99, 99])
    expect(db.prepare("SELECT qty FROM stock_moves WHERE kind = 'venda' AND ref_type = 'direct_sale'").pluck().all()).toEqual([-1, -1])

    db.prepare('UPDATE products SET price_cents = 1, cost_cents = 1').run()
    const undone = await ok<Sale>('POST', `/direct-sales/${sale.refId}/cancel`)
    expect(undone).toEqual({ ...sale, canceled: true })
    expect(await ok('POST', `/direct-sales/${sale.refId}/cancel`)).toEqual(undone)
    expect([stockOf(perfume), stockOf(creme)]).toEqual([100, 100])
    expect(lastActivity()).toBe('Desfez a venda de 2 produtos para Carla')
    await sell([{ productId: perfume, qty: 1 }])
    expect(lastActivity()).toBe('Vendeu 1 produto')
  })

  it('recusa sem gravar nada', async () => {
    const sale = await sell([{ productId: creme, qty: 1 }])
    const before = JSON.stringify([db.prepare('SELECT * FROM stock_moves').all(), db.prepare('SELECT * FROM direct_sales').all()])
    const refuse = async (status: number, code: string, path: string, body?: object) => {
      const res = await t.api('POST', path, body)
      expect(res, path).toMatchObject({ status, body: { error: { code } } })
      return res.body.error as { message: string; fields?: Record<string, string> }
    }
    const items = [{ productId: perfume, qty: 101 }, { productId: creme, qty: 1 }]
    expect((await refuse(409, 'not_enough_stock', '/direct-sales', { soldOn: now, items })).fields)
      .toEqual({ [`items.${perfume}`]: 'Só há 100 de Perfume em casa.' })
    await refuse(400, 'future_date', '/direct-sales', { soldOn: addDays(now, 1), items: [{ productId: creme, qty: 1 }] })
    await refuse(400, 'invalid', '/direct-sales', { soldOn: now, items: [] })
    await refuse(404, 'not_found', '/direct-sales', { soldOn: now, items: [{ productId: 999, qty: 1 }] })
    await refuse(404, 'not_found', '/direct-sales/999/cancel')
    db.prepare('UPDATE products SET archived_at = ?').run(nowIso())
    await refuse(409, 'archived', '/direct-sales', { soldOn: now, items: [{ productId: creme, qty: 1 }] })
    expect((await refuse(409, 'cannot_cancel', `/direct-sales/${sale.refId}/cancel`)).message).toContain('nos arquivados: Creme')
    expect(JSON.stringify([db.prepare('SELECT * FROM stock_moves').all(), db.prepare('SELECT * FROM direct_sales').all()])).toBe(before)
  })
})

describe('lista de vendas', () => {
  it('junta acertos e vendas minhas, com filtros e totais sem as desfeitas', async () => {
    await deliver(ana, [{ productId: perfume, qty: 2 }], ago(50))
    db.prepare('UPDATE products SET price_cents = 12_000 WHERE id = ?').run(perfume)
    await deliver(ana, [{ productId: perfume, qty: 5 }, { productId: creme, qty: 5 }], ago(40))
    await deliver(bia, [{ productId: creme, qty: 5 }], ago(40))
    const s1 = await settle(ana, [{ productId: perfume, sold: 3, returned: 0 }, { productId: creme, sold: 1, returned: 1 }], ago(20))
    await settle(ana, [{ productId: creme, sold: 0, returned: 1 }], ago(15))
    const s3 = await settle(bia, [{ productId: creme, sold: 2, returned: 0 }], ago(10))
    const d1 = await sell([{ productId: creme, qty: 1 }], ago(10))
    const d2 = await sell([{ productId: perfume, qty: 1 }], ago(1))
    await ok('POST', `/direct-sales/${d2.refId}/cancel`)

    const all = await list()
    expect(all.sales.map((s) => [s.key, s.canceled])).toEqual([[d2.key, true], [d1.key, false], [`acerto-${s3.id}`, false], [`acerto-${s1.id}`, false]])
    expect(all.nextCursor).toBeNull()
    expect(all.sales[3]).toMatchObject({
      source: 'acerto', refId: s1.id, soldOn: ago(20), person: { id: ana, name: 'Ana' }, customerName: null, qty: 4,
      items: [
        { product: { id: perfume }, qty: 2, priceCents: 10_000, totalCents: 20_000 },
        { product: { id: perfume }, qty: 1, priceCents: 12_000, totalCents: 12_000 },
        { product: { id: creme }, qty: 1, priceCents: 5_000, totalCents: 5_000 },
      ],
      totalCents: 37_000, commissionCents: 11_100, netCents: 25_900, profitCents: 25_900 - 13_500,
    })
    expect(all.totals).toEqual({ qty: 7, totalCents: 52_000, netCents: 25_900 + 7_000 + 5_000 })

    const keys = async (query: string) => (await list(query)).sales.map((s) => s.key)
    expect(await keys(`?personId=${ana}`)).toEqual([`acerto-${s1.id}`])
    expect(await keys(`?from=${ago(10)}&to=${ago(10)}`)).toEqual([d1.key, `acerto-${s3.id}`])
    expect(await keys(`?source=direta&from=&productId=`)).toEqual([d2.key, d1.key])
    expect(await keys(`?personId=${ana}&source=direta`)).toEqual([])
    const onlyCreme = await list(`?productId=${creme}`)
    expect(onlyCreme.sales.map((s) => [s.key, s.qty, s.items.length])).toEqual([[d1.key, 1, 1], [`acerto-${s3.id}`, 2, 1], [`acerto-${s1.id}`, 1, 1]])
    expect(onlyCreme.totals).toEqual({ qty: 4, totalCents: 20_000, netCents: 5_000 + 7_000 + 3_500 })
  })

  it('pagina de 30 em 30 sem repetir nem pular, mesmo com venda nova no meio', async () => {
    await deliver(ana, [{ productId: creme, qty: 40 }], ago(60))
    for (let i = 0; i < 70; i++) {
      const day = ago(Math.floor(((i * 7) % 20) / 3))
      if (i % 4 === 0) await settle(ana, [{ productId: creme, sold: 1, returned: 0 }], day)
      else await sell(i % 2 ? [{ productId: perfume, qty: 1 }] : [{ productId: creme, qty: 1 }, { productId: perfume, qty: 1 }], day)
    }
    const expected = (db.prepare('SELECT source, COALESCE(settlement_id, direct_sale_id) AS ref, MIN(id) AS id, sold_on FROM sale_lines GROUP BY source, ref ORDER BY sold_on DESC, id DESC')
      .all() as { source: string; ref: number }[]).map((r) => `${r.source}-${r.ref}`)
    const first = await list()
    await sell([{ productId: perfume, qty: 1 }])
    await ok('POST', `/direct-sales/${first.sales.find((s) => s.source === 'direta')!.refId}/cancel`)
    const second = await list(`?cursor=${first.nextCursor}`)
    const third = await list(`?cursor=${second.nextCursor}`)
    expect([first, second, third].map((p) => p.sales.length)).toEqual([30, 30, 10])
    expect([first, second, third].flatMap((p) => p.sales.map((s) => s.key))).toEqual(expected)
    expect(third.nextCursor).toBeNull()
    expect(second.totals).toEqual(third.totals)

    const prepare = vi.spyOn(db, 'prepare')
    await list()
    expect(prepare.mock.calls.length).toBeLessThanOrEqual(4)
    prepare.mockRestore()
  })

  it('exatamente 30 vendas cabem em uma página e filtro errado é recusado', async () => {
    for (let i = 0; i < 30; i++) await sell([{ productId: perfume, qty: 1 }])
    expect(await list()).toMatchObject({ nextCursor: null, totals: { qty: 30 } })
    for (const query of ['from=2026-02-30', 'personId=abc', 'source=outra', 'cursor=1', `from=${now}&to=${ago(1)}`]) {
      const res = await t.api('GET', `/sales?${query}`)
      expect(res, query).toMatchObject({ status: 400, body: { error: { code: 'invalid' } } })
      expect(res.body.error.message, query).not.toMatch(/invalid|expected/i)
    }
  })
})
