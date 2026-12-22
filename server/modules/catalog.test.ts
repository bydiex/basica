import { beforeEach, describe, expect, it } from 'vitest'
import type { DB } from '../db/client'
import { nowIso } from '../lib/http'
import { moveStock } from '../lib/stock'
import { testApp } from '../testing'

let t: ReturnType<typeof testApp>
beforeEach(() => { t = testApp() })

const create = async (o: object = {}) => {
  const r = await t.api('POST', '/products', { name: 'Lily 75 ml', priceCents: 20_000, costCents: 12_000, ...o })
  expect(r.status).toBe(200)
  return r.body
}
const summaries = () => t.db.prepare('SELECT summary FROM activity ORDER BY id').pluck().all()
const expectBalanced = (db: DB) =>
  expect(db.prepare(`SELECT p.id FROM products p WHERE p.stock <> (SELECT COALESCE(SUM(qty), 0) FROM stock_moves WHERE product_id = p.id)`).all()).toEqual([])

const person = (name: string) =>
  Number(t.db.prepare('INSERT INTO people (name, commission_bp, created_at, updated_at) VALUES (?, 3000, ?, ?)').run(name, nowIso(), nowIso()).lastInsertRowid)

function deliver(personId: number, productId: number, qty: number, o: { on?: string; sold?: number; returned?: number; canceled?: boolean } = {}) {
  const deliveryId = Number(t.db.prepare('INSERT INTO deliveries (person_id, delivered_on, canceled_at, created_at) VALUES (?, ?, ?, ?)')
    .run(personId, o.on ?? '2026-01-10', o.canceled ? nowIso() : null, nowIso()).lastInsertRowid)
  t.db.prepare(`INSERT INTO delivery_items (delivery_id, product_id, qty, price_cents, cost_cents, commission_bp, sold, returned)
                VALUES (?, ?, ?, 20000, 12000, 3000, ?, ?)`).run(deliveryId, productId, qty, o.sold ?? 0, o.returned ?? 0)
  const m = { productId, userId: t.userId, refType: 'delivery' as const, refId: deliveryId }
  moveStock(t.db, { ...m, qty: -qty, kind: 'entrega' })
  if (o.canceled) moveStock(t.db, { ...m, qty, kind: 'cancelamento' })
}
function sell(personId: number, productId: number, qty: number, on: string, canceled = false) {
  const settlementId = Number(t.db.prepare('INSERT INTO settlements (person_id, settled_on, created_at) VALUES (?, ?, ?)').run(personId, on, nowIso()).lastInsertRowid)
  t.db.prepare(`INSERT INTO sale_lines (source, settlement_id, person_id, product_id, sold_on, qty, price_cents, cost_cents, commission_cents, canceled_at, created_at)
                VALUES ('acerto', ?, ?, ?, ?, ?, 20000, 12000, ?, ?, ?)`)
    .run(settlementId, personId, productId, on, qty, qty * 6000, canceled ? nowIso() : null, nowIso())
  return settlementId
}

describe('cadastro', () => {
  it('cria com estoque inicial como movimento e registra no histórico', async () => {
    const p = await create({ initialStock: 8, minStock: 2, brand: ' Eudora ', category: '' })
    expect(p).toMatchObject({ name: 'Lily 75 ml', brand: 'Eudora', category: null, stock: 8, out: 0, sold: 0, low: false, archived: false, photoUrl: null })
    const { body } = await t.api('GET', `/products/${p.id}`)
    expect(body.moves).toMatchObject([{ kind: 'inicial', qty: 8, userName: 'Dona', personName: null }])
    expect(summaries()).toEqual(['Cadastrou Lily 75 ml'])
    expectBalanced(t.db)
  })

  it('sem estoque inicial não cria movimento', async () => {
    const p = await create()
    expect((await t.api('GET', `/products/${p.id}`)).body.moves).toEqual([])
  })

  it('muda só o que foi enviado e limpa campo vazio', async () => {
    const p = await create({ brand: 'Eudora', code: 'A1', minStock: 3 })
    const r = await t.api('PATCH', `/products/${p.id}`, { priceCents: 25_000, code: '' })
    expect(r.body).toMatchObject({ name: 'Lily 75 ml', brand: 'Eudora', code: null, priceCents: 25_000, costCents: 12_000, minStock: 3 })
    expect(summaries().at(-1)).toBe('Mudou os dados de Lily 75 ml')
  })

  it('recusa foto que não existe, ao criar e ao mudar', async () => {
    const bad = await t.api('POST', '/products', { name: 'X', priceCents: 1, photoId: 'nada' })
    expect(bad.status).toBe(400)
    expect(bad.body.error.fields.photoId).toMatch(/foto/)
    const p = await create()
    expect((await t.api('PATCH', `/products/${p.id}`, { photoId: 'nada' })).status).toBe(400)
  })

  it('guarda, troca e tira a foto', async () => {
    t.db.prepare("INSERT INTO photos (id, mime, bytes, created_at) VALUES ('f1', 'image/png', x'00', ?)").run(nowIso())
    const p = await create({ photoId: 'f1' })
    expect(p).toMatchObject({ photoId: 'f1', photoUrl: '/api/photos/f1' })
    expect((await t.api('PATCH', `/products/${p.id}`, { name: 'Lily' })).body.photoId).toBe('f1')
    expect((await t.api('PATCH', `/products/${p.id}`, { photoId: null })).body).toMatchObject({ photoId: null, photoUrl: null })
  })

  it('clique duplo com a mesma chave cadastra uma vez só', async () => {
    const send = () => t.api('POST', '/products', { name: 'Lily', priceCents: 1, initialStock: 2 }, { 'idempotency-key': 'k1' })
    expect((await send()).body).toEqual((await send()).body)
    expect((await t.api('GET', '/products')).body).toHaveLength(1)
  })

  it('responde 404 para produto que não existe', async () => {
    for (const [method, path] of [['GET', '/products/99'], ['PATCH', '/products/99'], ['POST', '/products/99/archive'], ['POST', '/products/99/restore']] as const)
      expect((await t.api(method, path, method === 'GET' ? undefined : {})).status).toBe(404)
    expect((await t.api('POST', '/products/99/stock', { kind: 'entrada', qty: 1 })).status).toBe(404)
  })
})

describe('lista', () => {
  it('ordena em português, com acentos e números', async () => {
    for (const name of ['Zaad', 'Égeo', 'Lily 100 ml', 'floratta', 'Lily 75 ml', 'Água de cheiro']) await create({ name })
    const { body } = await t.api('GET', '/products')
    expect(body.map((p: { name: string }) => p.name)).toEqual(['Água de cheiro', 'Égeo', 'floratta', 'Lily 75 ml', 'Lily 100 ml', 'Zaad'])
  })

  it('calcula com as pessoas, vendidos e estoque baixo, sem contar o que foi desfeito', async () => {
    const a = await create({ initialStock: 10, minStock: 5 })
    const b = await create({ name: 'Zaad', initialStock: 1 })
    const ana = person('Ana')
    deliver(ana, a.id, 5, { sold: 2, returned: 1 })
    deliver(ana, a.id, 3, { canceled: true })
    sell(ana, a.id, 2, '2026-02-01')
    sell(ana, a.id, 4, '2026-02-01', true)
    const { body } = await t.api('GET', '/products')
    expect(body).toMatchObject([
      { id: a.id, stock: 5, out: 2, sold: 2, low: true },
      { id: b.id, stock: 1, out: 0, sold: 0, low: false },
    ])
  })
})

describe('detalhe', () => {
  it('mostra quem está com o produto, movimentos, receita, lucro e última venda', async () => {
    const p = await create({ initialStock: 20 })
    const ana = person('Ana')
    const bia = person('Bia')
    deliver(ana, p.id, 3, { on: '2026-01-20' })
    deliver(ana, p.id, 2, { on: '2026-01-05', sold: 1 })
    deliver(bia, p.id, 1, { on: '2026-01-02' })
    deliver(bia, p.id, 2, { on: '2026-01-01', sold: 2 })
    const settlement = sell(ana, p.id, 1, '2026-02-01')
    sell(bia, p.id, 2, '2026-03-01')
    sell(bia, p.id, 2, '2026-04-01', true)
    moveStock(t.db, { productId: p.id, qty: 1, kind: 'devolucao', userId: t.userId, refType: 'settlement', refId: settlement })
    const { body } = await t.api('GET', `/products/${p.id}`)
    expect(body.holders).toEqual([
      { personId: ana, personName: 'Ana', qty: 4, since: '2026-01-05' },
      { personId: bia, personName: 'Bia', qty: 1, since: '2026-01-02' },
    ])
    expect(body).toMatchObject({ revenueCents: 60_000, profitCents: 6_000, lastSoldOn: '2026-03-01' })
    expect(body.moves.slice(0, 2)).toMatchObject([{ kind: 'devolucao', personName: 'Ana' }, { kind: 'entrega', personName: 'Bia' }])
    expect(body.moves.at(-1)).toMatchObject({ kind: 'inicial', personName: null })
  })

  it('traz só os últimos 100 movimentos', async () => {
    const p = await create({ initialStock: 1 })
    for (let i = 0; i < 105; i++) moveStock(t.db, { productId: p.id, qty: 1, kind: 'entrada', userId: t.userId })
    const { moves } = (await t.api('GET', `/products/${p.id}`)).body
    expect(moves).toHaveLength(100)
    expect(moves[0].id).toBeGreaterThan(moves[99].id)
  })
})

describe('estoque', () => {
  it('entrada soma, perda subtrai, ajuste recebe a contagem certa', async () => {
    const p = await create()
    const change = async (kind: string, qty: number) => (await t.api('POST', `/products/${p.id}/stock`, { kind, qty, note: 'x' })).body.stock
    expect(await change('entrada', 10)).toBe(10)
    expect(await change('entrada', 1)).toBe(11)
    expect(await change('perda', 3)).toBe(8)
    expect(await change('ajuste', 7)).toBe(7)
    expect(await change('ajuste', 7)).toBe(7)
    expect(await change('ajuste', 0)).toBe(0)
    expect((await t.api('GET', `/products/${p.id}`)).body.moves.map((m: { qty: number }) => m.qty)).toEqual([-7, -1, -3, 1, 10])
    expect(summaries().slice(1)).toEqual([
      'Chegaram 10 de Lily 75 ml', 'Chegou 1 de Lily 75 ml', 'Registrou a perda de 3 de Lily 75 ml',
      'Corrigiu a contagem de Lily 75 ml de 8 para 7', 'Corrigiu a contagem de Lily 75 ml de 7 para 0',
    ])
    expectBalanced(t.db)
  })

  it('recusa quantidade zero em entrada e perda, e perda maior que o que há em casa', async () => {
    const p = await create({ initialStock: 2 })
    for (const kind of ['entrada', 'perda']) {
      const r = await t.api('POST', `/products/${p.id}/stock`, { kind, qty: 0 })
      expect(r.status).toBe(400)
      expect(r.body.error.fields.qty).toBeTruthy()
    }
    const r = await t.api('POST', `/products/${p.id}/stock`, { kind: 'perda', qty: 3 })
    expect(r).toMatchObject({ status: 409, body: { error: { message: 'Só há 2 de Lily 75 ml em casa.' } } })
    expect((await t.api('GET', `/products/${p.id}`)).body.stock).toBe(2)
    expectBalanced(t.db)
  })

  it('chegada de vários produtos soma e atualiza o custo enviado', async () => {
    const a = await create({ initialStock: 1 })
    const b = await create({ name: 'Zaad' })
    const r = await t.api('POST', '/stock-entries', { items: [{ productId: a.id, qty: 4, costCents: 13_000 }, { productId: b.id, qty: 2 }], note: 'pedido 7' })
    expect(r.body).toEqual({ ok: true })
    expect((await t.api('GET', '/products')).body).toMatchObject([{ stock: 5, costCents: 13_000 }, { stock: 2, costCents: 12_000 }])
    expect(summaries().at(-1)).toBe('Chegaram 6 unidades de 2 produtos')
    await t.api('POST', '/stock-entries', { items: [{ productId: a.id, qty: 10 }] })
    expect(summaries().at(-1)).toBe('Chegaram 10 de Lily 75 ml')
    expectBalanced(t.db)
  })

  it('chegada com um produto errado não grava nada', async () => {
    const a = await create()
    expect((await t.api('POST', '/stock-entries', { items: [{ productId: a.id, qty: 4 }, { productId: 99, qty: 1 }] })).status).toBe(404)
    expect((await t.api('GET', `/products/${a.id}`)).body).toMatchObject({ stock: 0, moves: [] })
  })
})

describe('arquivar', () => {
  it('recusa com unidade em casa ou com alguém', async () => {
    const p = await create({ initialStock: 2 })
    expect((await t.api('POST', `/products/${p.id}/archive`)).body.error.message).toMatch(/2 de Lily 75 ml em casa/)
    deliver(person('Ana'), p.id, 2)
    const r = await t.api('POST', `/products/${p.id}/archive`)
    expect(r.status).toBe(409)
    expect(r.body.error.message).toMatch(/com as pessoas/)
  })

  it('arquiva, sai da lista, não recebe estoque e volta', async () => {
    const p = await create()
    expect((await t.api('POST', `/products/${p.id}/archive`)).body.archived).toBe(true)
    expect((await t.api('GET', '/products')).body).toEqual([])
    expect((await t.api('GET', '/products?status=archived')).body).toMatchObject([{ id: p.id }])
    expect((await t.api('POST', `/products/${p.id}/stock`, { kind: 'entrada', qty: 1 })).status).toBe(409)
    expect((await t.api('POST', '/stock-entries', { items: [{ productId: p.id, qty: 1 }] })).status).toBe(409)
    expect((await t.api('POST', `/products/${p.id}/restore`)).body.archived).toBe(false)
    expect(summaries()).toEqual(['Cadastrou Lily 75 ml', 'Arquivou Lily 75 ml', 'Tirou Lily 75 ml dos arquivados'])
  })
})
