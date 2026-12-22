import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Report } from '../../shared/types'
import { addUser, testApp } from '../testing'

const NOW = new Date('2026-12-15T15:00:00Z')

function setup() {
  const t = testApp()
  const { db, userId } = t
  const id = (r: { lastInsertRowid: number | bigint }) => Number(r.lastInsertRowid)
  const at = '2026-01-05T12:00:00.000Z'
  const product = (o: { name?: string; brand?: string | null; category?: string | null; stock?: number; cost?: number; price?: number; createdAt?: string } = {}) =>
    id(db.prepare('INSERT INTO products (name, brand, category, stock, cost_cents, price_cents, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(o.name ?? 'Perfume', o.brand ?? null, o.category ?? null, o.stock ?? 0, o.cost ?? 4000, o.price ?? 10000, o.createdAt ?? at, at))
  const person = (name: string) =>
    id(db.prepare('INSERT INTO people (name, commission_bp, created_at, updated_at) VALUES (?, 3000, ?, ?)').run(name, at, at))
  const deliver = (personId: number, productId: number, qty: number, o: { on?: string; due?: string | null } = {}) => {
    const delivery = id(db.prepare('INSERT INTO deliveries (person_id, delivered_on, due_on, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(personId, o.on ?? '2026-10-01', o.due ?? null, userId, at))
    return id(db.prepare('INSERT INTO delivery_items (delivery_id, product_id, qty, price_cents, cost_cents, commission_bp) VALUES (?, ?, ?, 10000, 4000, 3000)')
      .run(delivery, productId, qty))
  }
  const sell = (o: { on: string; productId: number; personId?: number; qty?: number; price?: number; cost?: number; commission?: number; canceled?: boolean }) => {
    const qty = o.qty ?? 1
    const settlement = o.personId === undefined ? null
      : id(db.prepare('INSERT INTO settlements (person_id, settled_on, created_at) VALUES (?, ?, ?)').run(o.personId, o.on, at))
    const direct = o.personId === undefined ? id(db.prepare('INSERT INTO direct_sales (sold_on, created_at) VALUES (?, ?)').run(o.on, at)) : null
    const price = o.price ?? 10000
    db.prepare(`INSERT INTO sale_lines (source, settlement_id, direct_sale_id, person_id, product_id, sold_on, qty, price_cents, cost_cents, commission_cents, canceled_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(settlement ? 'acerto' : 'direta', settlement, direct, o.personId ?? null, o.productId, o.on, qty, price, o.cost ?? 4000,
        o.commission ?? (settlement ? qty * price * 0.3 : 0), o.canceled ? at : null, at)
  }
  const pay = (personId: number, on: string, cents: number, canceled = false) =>
    db.prepare("INSERT INTO payments (person_id, paid_on, amount_cents, method, canceled_at, created_at) VALUES (?, ?, ?, 'pix', ?, ?)")
      .run(personId, on, cents, canceled ? at : null, at)
  const report = async (from: string, to: string) => {
    const r = await t.api('GET', `/reports?from=${from}&to=${to}`)
    expect(r.status).toBe(200)
    return r.body as Report
  }
  const csv = async (from: string, to: string) => {
    const { cookie } = addUser(db, { email: 'planilha@exemplo.test' })
    const res = await t.app.request(`/api/reports/export?from=${from}&to=${to}`, { headers: { cookie } })
    return { res, bytes: new Uint8Array(await res.clone().arrayBuffer()), text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer()) }
  }
  return { ...t, product, person, deliver, sell, pay, report, csv }
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: NOW }) })
afterEach(() => { vi.useRealTimers() })

describe('GET /reports', () => {
  it('soma vendido, comissão, sua parte, custo e lucro sem contar o que foi desfeito', async () => {
    const t = setup()
    const perfume = t.product()
    const ana = t.person('Ana')
    t.sell({ on: '2026-12-02', productId: perfume, personId: ana, qty: 3 })
    t.sell({ on: '2026-12-03', productId: perfume, qty: 1, price: 9000 })
    t.sell({ on: '2026-12-04', productId: perfume, personId: ana, qty: 9, canceled: true })
    t.pay(ana, '2026-12-02', 15000)
    t.pay(ana, '2026-12-03', 700, true)
    t.pay(ana, '2026-11-30', 900)

    const r = await t.report('2026-12-01', '2026-12-15')
    expect(r.totals).toEqual({ qty: 4, revenueCents: 39000, commissionCents: 9000, netCents: 30000, costCents: 16000, profitCents: 14000 })
    expect(r.receivedCents).toBe(15000)
    expect(r.directSales).toEqual({ qty: 1, revenueCents: 9000 })
    expect(r.products).toEqual([{ product: { id: perfume, name: 'Perfume', brand: null, photoUrl: null }, qty: 4, revenueCents: 39000, profitCents: 14000 }])
    expect(r.people).toEqual([{ person: { id: ana, name: 'Ana' }, qty: 3, revenueCents: 30000, commissionCents: 9000, netCents: 21000 }])
  })

  it('compara com o mesmo número de dias logo antes', async () => {
    const t = setup()
    const p = t.product()
    t.sell({ on: '2026-11-15', productId: p })
    t.sell({ on: '2026-11-16', productId: p, qty: 2 })
    t.sell({ on: '2026-11-30', productId: p, qty: 4 })
    t.sell({ on: '2026-12-01', productId: p, qty: 8 })
    const r = await t.report('2026-12-01', '2026-12-15')
    expect(r.previous.qty).toBe(6)
    expect(r.totals.qty).toBe(8)
  })

  it('mostra todos os dias até 62 dias e todos os meses acima disso', async () => {
    const t = setup()
    const p = t.product()
    t.sell({ on: '2026-10-15', productId: p, qty: 2 })
    t.sell({ on: '2026-12-15', productId: p })

    const days = await t.report('2026-10-15', '2026-12-15')
    expect(days.bucketBy).toBe('day')
    expect(days.series).toHaveLength(62)
    expect(days.series[0]).toEqual({ bucket: '2026-10-15', qty: 2, revenueCents: 20000, netCents: 20000 })
    expect(days.series[1]).toEqual({ bucket: '2026-10-16', qty: 0, revenueCents: 0, netCents: 0 })
    expect(days.series.at(-1)?.qty).toBe(1)

    const months = await t.report('2025-11-20', '2026-12-15')
    expect(months.bucketBy).toBe('month')
    expect(months.series.map((s) => s.bucket)).toEqual([
      '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
    ])
    expect(months.series.reduce((n, s) => n + s.qty, 0)).toBe(3)
  })

  it('"Tudo" começa na primeira venda, sem série gigante', async () => {
    const t = setup()
    const p = t.product()
    const empty = await t.report('2000-01-01', '2026-12-15')
    expect(empty).toMatchObject({ from: '2026-12-01', to: '2026-12-15', bucketBy: 'day' })
    expect(empty.series).toHaveLength(15)

    t.sell({ on: '2026-12-10', productId: p })
    expect(await t.report('2000-01-01', '2026-12-15')).toMatchObject({ from: '2026-12-10', bucketBy: 'day', totals: { qty: 1 }, previous: { qty: 0 } })

    t.sell({ on: '2025-03-12', productId: p })
    const all = await t.report('0001-01-01', '9999-12-31')
    expect(all).toMatchObject({ from: '2025-03-12', to: '2026-12-15', bucketBy: 'month', totals: { qty: 2 } })
    expect(all.series).toHaveLength(22)
  })

  it('junta categorias iguais e separa o que não tem categoria', async () => {
    const t = setup()
    t.sell({ on: '2026-12-01', productId: t.product({ category: 'Perfume' }), qty: 2 })
    t.sell({ on: '2026-12-01', productId: t.product({ category: 'perfume' }) })
    t.sell({ on: '2026-12-01', productId: t.product({ category: null }) })
    const { categories } = await t.report('2026-12-01', '2026-12-15')
    expect(categories.map((c) => [c.category.toLowerCase(), c.qty, c.revenueCents])).toEqual([['perfume', 3, 30000], ['sem categoria', 1, 10000]])
  })

  it('aponta o que está parado há 60 dias ou mais, em casa ou com alguém', async () => {
    const t = setup()
    const ana = t.person('Ana')
    const neverSold = t.product({ name: 'Nunca vendeu', stock: 2, createdAt: '2026-10-16T15:00:00.000Z' })
    const recent = t.product({ name: 'Chegou agora', stock: 2, createdAt: '2026-10-17T15:00:00.000Z' })
    const soldLately = t.product({ name: 'Vendeu', stock: 5 })
    t.sell({ on: '2026-12-01', productId: soldLately })
    const undone = t.product({ name: 'Venda desfeita', stock: 1 })
    t.sell({ on: '2026-12-01', productId: undone, canceled: true })
    const withAna = t.product({ name: 'Com a Ana' })
    t.sell({ on: '2026-09-01', productId: withAna })
    t.deliver(ana, withAna, 3)
    t.product({ name: 'Acabou', stock: 0 })

    const { idle } = await t.report('2026-12-01', '2026-12-15')
    expect(idle.map((i) => [i.product.id, i.stock, i.out, i.daysIdle, i.costCents])).toEqual([
      [undone, 1, 0, 344, 4000], [withAna, 0, 3, 105, 12000], [neverSold, 2, 0, 60, 8000],
    ])
    expect(idle.some((i) => i.product.id === recent)).toBe(false)
  })

  it('recusa período invertido ou data que não existe', async () => {
    const t = setup()
    for (const q of ['from=2026-12-10&to=2026-12-01', 'from=2026-02-30&to=2026-03-01', 'from=2026-12-01', ''])
      expect((await t.api('GET', `/reports?${q}`)).status).toBe(400)
    const { body } = await t.api('GET', '/reports?from=2026-12-10&to=2026-12-01')
    expect(body.error.message).toBe('O começo precisa vir antes do fim.')
  })
})

describe('GET /reports/export', () => {
  it('gera a planilha que o Excel em português abre certo', async () => {
    const t = setup()
    const ana = t.person('Ana "Nana"; Souza')
    const p = t.product({ name: 'Perfume; 50 ml', brand: 'Natura' })
    t.sell({ on: '2026-12-02', productId: p, personId: ana, qty: 2, price: 12345, commission: 7407 })
    t.sell({ on: '2026-12-03', productId: p, qty: 1, price: 3000 })
    t.sell({ on: '2026-12-03', productId: p, canceled: true })
    t.sell({ on: '2026-11-30', productId: p })
    const { res, bytes, text } = await t.csv('2026-12-01', '2026-12-15')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/csv')
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="vendas-2026-12-01-a-2026-12-15.csv"')
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(text.slice(1).split('\r\n')).toEqual([
      'Data;Produto;Marca;Pessoa;Quantidade;Preço;Total;Comissão;Você recebe;Custo;Lucro',
      '02/12/2026;"Perfume; 50 ml";Natura;"Ana ""Nana""; Souza";2;123,45;246,90;74,07;172,83;80,00;92,83',
      '03/12/2026;"Perfume; 50 ml";Natura;Venda minha;1;30,00;30,00;0,00;30,00;40,00;-10,00',
      '',
    ])
  })

  it('não deixa texto virar fórmula', async () => {
    const t = setup()
    const names = ['=1+1', '+55 31', '-10%', '@soma']
    for (const name of names) t.sell({ on: '2026-12-02', productId: t.product({ name, brand: '=HYPERLINK("x";"y")' }), personId: t.person(name) })
    const { text } = await t.csv('2026-12-01', '2026-12-15')
    const rows = text.slice(1).split('\r\n').slice(1, -1)
    rows.forEach((row, i) => expect(row).toMatch(new RegExp(`^02/12/2026;'${names[i]!.replace(/[+]/g, '\\+')};"'=HYPERLINK\\(""x"";""y""\\)";'`)))
    expect(rows).toHaveLength(4)
  })
})
