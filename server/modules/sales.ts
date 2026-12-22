import { z } from 'zod'
import { plural } from '../../shared/money'
import { directSaleInput, periodQuery } from '../../shared/schemas'
import type { PaymentMethod, Sale, SalesPage, SaleSource } from '../../shared/types'
import type { DB } from '../db/client'
import { ApiError, body, idParam, logActivity, nowIso, parse, router, write } from '../lib/http'
import { moveStock } from '../lib/stock'
import { productRef } from './catalog'
import { archivedProblem, assertNotFuture, takeableItems } from './consignment'

export const salesRoutes = router()

salesRoutes.post('/direct-sales', async (c) => {
  const input = await body(c, directSaleInput)
  return c.json(write(c, (db) => createDirectSale(db, c.get('user').id, input)))
})
salesRoutes.post('/direct-sales/:id/cancel', (c) => c.json(write(c, (db) => cancelDirectSale(db, c.get('user').id, idParam(c)))))
salesRoutes.get('/sales', (c) => {
  const sent = Object.entries(c.req.query()).filter(([, value]) => value)
  return c.json(listSales(c.get('db'), parse(salesQuery, Object.fromEntries(sent))))
})

const PAGE = 30
const day = periodQuery.shape.from.optional()
const id = z.string().regex(/^[1-9]\d{0,14}$/, 'Este filtro não existe. Limpe os filtros e tente de novo.').transform(Number).optional()
const salesQuery = z.object({
  from: day, to: day, personId: id, productId: id,
  source: z.enum(['acerto', 'direta'], 'Este filtro não existe. Limpe os filtros e tente de novo.').optional(),
  cursor: z.string().regex(/^\d{4}-\d{2}-\d{2}_\d{1,15}$/, 'Volte ao começo da lista e tente de novo.').optional(),
}).refine((q) => !q.from || !q.to || q.from <= q.to, 'O começo precisa vir antes do fim.')

interface SaleRow {
  line_id: number; source: SaleSource; ref_id: number; sold_on: string; canceled_at: string | null
  qty: number; price_cents: number; cost_cents: number; commission_cents: number
  id: number; name: string; brand: string | null; photo_id: string | null
  person_id: number | null; person_name: string | null; customer_name: string | null
  method: PaymentMethod | null; note: string | null
}
const saleRows = `
  SELECT v.id AS line_id, v.source, COALESCE(v.settlement_id, v.direct_sale_id) AS ref_id, v.sold_on, v.canceled_at,
         v.qty, v.price_cents, v.cost_cents, v.commission_cents, p.id, p.name, p.brand, p.photo_id,
         v.person_id, pe.name AS person_name, d.customer_name, d.method, d.note
  FROM sale_lines v JOIN products p ON p.id = v.product_id
  LEFT JOIN people pe ON pe.id = v.person_id LEFT JOIN direct_sales d ON d.id = v.direct_sale_id`

/** Junta as linhas de cada venda, na ordem em que chegam. */
function toSales(rows: SaleRow[]): Sale[] {
  const sales = new Map<string, Sale>()
  for (const r of rows) {
    const key = `${r.source}-${r.ref_id}`
    let sale = sales.get(key)
    if (!sale) sales.set(key, sale = {
      key, source: r.source, refId: r.ref_id, soldOn: r.sold_on, canceled: r.canceled_at !== null,
      person: r.person_id === null ? null : { id: r.person_id, name: r.person_name ?? '' }, customerName: r.customer_name,
      method: r.method, note: r.note,
      items: [], qty: 0, totalCents: 0, commissionCents: 0, netCents: 0, profitCents: 0,
    })
    const totalCents = r.qty * r.price_cents
    const item = sale.items.find((i) => i.product.id === r.id && i.priceCents === r.price_cents)
    if (item) { item.qty += r.qty; item.totalCents += totalCents }
    else sale.items.push({ product: productRef(r), qty: r.qty, priceCents: r.price_cents, totalCents })
    sale.qty += r.qty
    sale.totalCents += totalCents
    sale.commissionCents += r.commission_cents
    sale.netCents += totalCents - r.commission_cents
    sale.profitCents += totalCents - r.commission_cents - r.qty * r.cost_cents
  }
  return [...sales.values()]
}

/**
 * As linhas de uma venda são gravadas juntas, então seus ids são seguidos: o primeiro id
 * ordena as vendas do mesmo dia e serve de cursor.
 */
function listSales(db: DB, q: z.output<typeof salesQuery>): SalesPage {
  const [cursorDay, cursorLine] = q.cursor?.split('_') ?? []
  const params = {
    from: q.from ?? null, to: q.to ?? null, personId: q.personId ?? null, productId: q.productId ?? null, source: q.source ?? null,
  }
  const matches = `(@from IS NULL OR v.sold_on >= @from) AND (@to IS NULL OR v.sold_on <= @to)
    AND (@personId IS NULL OR v.person_id = @personId) AND (@productId IS NULL OR v.product_id = @productId)
    AND (@source IS NULL OR v.source = @source)`
  const rows = db.prepare(`${saleRows}
    JOIN (SELECT MIN(v.id) AS first_id, MAX(v.id) AS last_id FROM sale_lines v
          WHERE ${matches} AND (@cursorDay IS NULL OR (v.sold_on, v.id) < (@cursorDay, @cursorLine))
          GROUP BY v.source, v.settlement_id, v.direct_sale_id
          ORDER BY v.sold_on DESC, first_id DESC LIMIT ${PAGE + 1}) page ON v.id BETWEEN page.first_id AND page.last_id
    WHERE ${matches} ORDER BY v.sold_on DESC, page.first_id DESC, v.id`)
    .all({ ...params, cursorDay: cursorDay ?? null, cursorLine: cursorLine ? Number(cursorLine) : null }) as SaleRow[]
  const totals = db.prepare(`
    SELECT COALESCE(SUM(v.qty), 0) AS qty, COALESCE(SUM(v.qty * v.price_cents), 0) AS totalCents,
           COALESCE(SUM(v.qty * v.price_cents - v.commission_cents), 0) AS netCents
    FROM sale_lines v WHERE ${matches} AND v.canceled_at IS NULL`).get(params) as SalesPage['totals']

  const found = toSales(rows)
  const sales = found.slice(0, PAGE)
  const last = found.length > PAGE ? sales.at(-1) : undefined
  const lastLine = last && rows.find((r) => r.source === last.source && r.ref_id === last.refId)
  return { sales, nextCursor: lastLine ? `${lastLine.sold_on}_${lastLine.line_id}` : null, totals }
}

function getDirectSale(db: DB, saleId: number): Sale {
  const [sale] = toSales(db.prepare(`${saleRows} WHERE v.direct_sale_id = ? ORDER BY v.id`).all(saleId) as SaleRow[])
  if (!sale) throw new ApiError(404, 'not_found', 'Esta venda não foi encontrada. Volte e tente de novo.')
  return sale
}

const describe = (sale: Sale) =>
  `${plural(sale.qty, 'produto', 'produtos')}${sale.customerName ? ` para ${sale.customerName}` : ''}`

function createDirectSale(db: DB, userId: number, input: z.output<typeof directSaleInput>): Sale {
  assertNotFuture(input.soldOn, 'soldOn')
  const items = takeableItems(db, input.items)
  const now = nowIso()
  const saleId = Number(db.prepare('INSERT INTO direct_sales (sold_on, customer_name, method, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(input.soldOn, input.customerName, input.method, input.note, userId, now).lastInsertRowid)
  const addLine = db.prepare(`INSERT INTO sale_lines (source, direct_sale_id, product_id, sold_on, qty, price_cents, cost_cents, created_at)
    VALUES ('direta', ?, ?, ?, ?, ?, ?, ?)`)
  for (const { product, qty, priceCents } of items) {
    addLine.run(saleId, product.id, input.soldOn, qty, priceCents ?? product.price_cents, product.cost_cents, now)
    moveStock(db, { productId: product.id, qty: -qty, kind: 'venda', userId, refType: 'direct_sale', refId: saleId })
  }
  const sale = getDirectSale(db, saleId)
  logActivity(db, { userId, kind: 'sale.create', summary: `Vendeu ${describe(sale)}`, refType: 'direct_sale', refId: saleId })
  return sale
}

function cancelDirectSale(db: DB, userId: number, saleId: number): Sale {
  const sale = getDirectSale(db, saleId)
  if (sale.canceled) return sale
  const problem = archivedProblem(db, sale.items.map((i) => i.product.id))
  if (problem) throw new ApiError(409, 'cannot_cancel', problem)
  const now = nowIso()
  db.prepare('UPDATE direct_sales SET canceled_at = ? WHERE id = ?').run(now, saleId)
  db.prepare('UPDATE sale_lines SET canceled_at = ? WHERE direct_sale_id = ?').run(now, saleId)
  for (const { product, qty } of sale.items)
    moveStock(db, { productId: product.id, qty, kind: 'cancelamento', userId, refType: 'direct_sale', refId: saleId })
  logActivity(db, {
    userId, kind: 'sale.cancel', refType: 'direct_sale', refId: saleId, summary: `Desfez a venda de ${describe(sale)}`,
  })
  return getDirectSale(db, saleId)
}
