import type { Product, ProductDetail, ProductRef, StockMove } from '../../shared/types'
import { plural } from '../../shared/money'
import { createProductInput, stockChangeInput, stockEntryInput, updateProductInput } from '../../shared/schemas'
import type { DB } from '../db/client'
import { ApiError, body, idParam, logActivity, nowIso, router, write } from '../lib/http'
import { moveStock } from '../lib/stock'

export const catalogRoutes = router()

export const collator = new Intl.Collator('pt-BR', { numeric: true })
export const photoUrl = (photoId: string | null) => (photoId ? `/api/photos/${photoId}` : null)

/** Aceita qualquer linha com as colunas id, name, brand e photo_id da tabela products. */
export const productRef = (r: { id: number; name: string; brand: string | null; photo_id: string | null }): ProductRef =>
  ({ id: r.id, name: r.name, brand: r.brand, photoUrl: photoUrl(r.photo_id) })

interface ProductRow {
  id: number; name: string; brand: string | null; category: string | null; code: string | null; photo_id: string | null
  cost_cents: number; price_cents: number; stock: number; min_stock: number; archived_at: string | null; created_at: string
  held: number; sold: number
}
const productSql = `
  SELECT p.*, COALESCE(h.n, 0) AS held, COALESCE(s.n, 0) AS sold
  FROM products p
  LEFT JOIN (SELECT i.product_id, SUM(i.qty - i.sold - i.returned) AS n
             FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id
             WHERE d.canceled_at IS NULL GROUP BY i.product_id) h ON h.product_id = p.id
  LEFT JOIN (SELECT product_id, SUM(qty) AS n FROM sale_lines WHERE canceled_at IS NULL GROUP BY product_id) s ON s.product_id = p.id`

const toProduct = (r: ProductRow): Product => ({
  ...productRef(r), category: r.category, code: r.code, photoId: r.photo_id,
  costCents: r.cost_cents, priceCents: r.price_cents, minStock: r.min_stock,
  stock: r.stock, out: r.held, sold: r.sold,
  low: r.min_stock > 0 && r.stock <= r.min_stock, archived: r.archived_at !== null, createdAt: r.created_at,
})

function getProduct(db: DB, id: number): Product {
  const row = db.prepare(`${productSql} WHERE p.id = ?`).get(id) as ProductRow | undefined
  if (!row) throw new ApiError(404, 'not_found', 'Este produto não foi encontrado. Volte e tente de novo.')
  return toProduct(row)
}

function getActiveProduct(db: DB, id: number): Product {
  const p = getProduct(db, id)
  if (p.archived) throw new ApiError(409, 'archived', `${p.name} está nos arquivados. Tire de lá antes de mexer na quantidade.`)
  return p
}

function checkPhoto(db: DB, photoId: string | null | undefined) {
  if (!photoId || db.prepare('SELECT 1 FROM photos WHERE id = ?').get(photoId)) return
  const message = 'Esta foto não foi encontrada. Escolha a foto de novo.'
  throw new ApiError(400, 'invalid', message, { photoId: message })
}

const arrived = (qty: number) => (qty === 1 ? 'Chegou 1' : `Chegaram ${qty}`)

catalogRoutes.get('/products', (c) => {
  const archived = c.req.query('status') === 'archived'
  const rows = c.get('db').prepare(`${productSql} WHERE p.archived_at IS ${archived ? 'NOT NULL' : 'NULL'}`).all() as ProductRow[]
  return c.json(rows.map(toProduct).sort((a, b) => collator.compare(a.name, b.name) || a.id - b.id))
})

catalogRoutes.get('/products/:id', (c) => {
  const db = c.get('db')
  const product = getProduct(db, idParam(c))
  const holders = db.prepare(`
    SELECT pe.id AS personId, pe.name AS personName, SUM(i.qty - i.sold - i.returned) AS qty, MIN(d.delivered_on) AS since
    FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id JOIN people pe ON pe.id = d.person_id
    WHERE i.product_id = ? AND d.canceled_at IS NULL AND i.qty > i.sold + i.returned
    GROUP BY pe.id`).all(product.id) as ProductDetail['holders']
  const moves = db.prepare(`
    SELECT m.id, m.kind, m.qty, m.note, pe.name AS personName, u.name AS userName, m.created_at AS createdAt
    FROM stock_moves m
    LEFT JOIN deliveries d ON m.ref_type = 'delivery' AND d.id = m.ref_id
    LEFT JOIN settlements s ON m.ref_type = 'settlement' AND s.id = m.ref_id
    LEFT JOIN people pe ON pe.id = COALESCE(d.person_id, s.person_id)
    LEFT JOIN users u ON u.id = m.user_id
    WHERE m.product_id = ? ORDER BY m.id DESC LIMIT 100`).all(product.id) as StockMove[]
  const sales = db.prepare(`
    SELECT COALESCE(SUM(qty * price_cents), 0) AS revenueCents,
           COALESCE(SUM(qty * (price_cents - cost_cents) - commission_cents), 0) AS profitCents, MAX(sold_on) AS lastSoldOn
    FROM sale_lines WHERE product_id = ? AND canceled_at IS NULL`)
    .get(product.id) as Pick<ProductDetail, 'revenueCents' | 'profitCents' | 'lastSoldOn'>
  holders.sort((a, b) => b.qty - a.qty || collator.compare(a.personName, b.personName))
  return c.json({ ...product, holders, moves, ...sales } satisfies ProductDetail)
})

catalogRoutes.post('/products', async (c) => {
  const input = await body(c, createProductInput)
  const userId = c.get('user').id
  return c.json(write(c, (db) => {
    checkPhoto(db, input.photoId)
    const now = nowIso()
    const id = Number(db.prepare(`
      INSERT INTO products (name, brand, category, code, photo_id, cost_cents, price_cents, min_stock, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(input.name, input.brand, input.category, input.code, input.photoId, input.costCents, input.priceCents, input.minStock, now, now).lastInsertRowid)
    moveStock(db, { productId: id, qty: input.initialStock, kind: 'inicial', userId })
    logActivity(db, { userId, kind: 'product.create', summary: `Cadastrou ${input.name}`, refType: 'product', refId: id })
    return getProduct(db, id)
  }))
})

catalogRoutes.patch('/products/:id', async (c) => {
  const id = idParam(c)
  const input = await body(c, updateProductInput)
  const userId = c.get('user').id
  return c.json(write(c, (db) => {
    const p = getProduct(db, id)
    checkPhoto(db, input.photoId)
    const next = { ...p, ...input }
    db.prepare(`UPDATE products SET name = ?, brand = ?, category = ?, code = ?, photo_id = ?,
                cost_cents = ?, price_cents = ?, min_stock = ?, updated_at = ? WHERE id = ?`)
      .run(next.name, next.brand || null, next.category || null, next.code || null, next.photoId || null,
        next.costCents, next.priceCents, next.minStock, nowIso(), id)
    logActivity(db, { userId, kind: 'product.update', summary: `Mudou os dados de ${next.name}`, refType: 'product', refId: id })
    return getProduct(db, id)
  }))
})

catalogRoutes.post('/products/:id/archive', (c) => {
  const id = idParam(c)
  const userId = c.get('user').id
  return c.json(write(c, (db) => {
    const p = getProduct(db, id)
    if (p.archived) return p
    if (p.out > 0) throw new ApiError(409, 'product_in_use', `Ainda há ${p.out} de ${p.name} com as pessoas. Faça o acerto antes de arquivar.`)
    if (p.stock > 0) throw new ApiError(409, 'product_in_use', `Ainda há ${p.stock} de ${p.name} em casa. Venda, entregue ou corrija a contagem antes de arquivar.`)
    db.prepare('UPDATE products SET archived_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id)
    logActivity(db, { userId, kind: 'product.archive', summary: `Arquivou ${p.name}`, refType: 'product', refId: id })
    return getProduct(db, id)
  }))
})

catalogRoutes.post('/products/:id/restore', (c) => {
  const id = idParam(c)
  const userId = c.get('user').id
  return c.json(write(c, (db) => {
    const p = getProduct(db, id)
    if (!p.archived) return p
    db.prepare('UPDATE products SET archived_at = NULL, updated_at = ? WHERE id = ?').run(nowIso(), id)
    logActivity(db, { userId, kind: 'product.restore', summary: `Tirou ${p.name} dos arquivados`, refType: 'product', refId: id })
    return getProduct(db, id)
  }))
})

catalogRoutes.post('/products/:id/stock', async (c) => {
  const id = idParam(c)
  const { kind, qty, note } = await body(c, stockChangeInput)
  if (qty === 0 && kind !== 'ajuste') {
    const message = 'A quantidade precisa ser pelo menos 1.'
    throw new ApiError(400, 'invalid', message, { qty: message })
  }
  const userId = c.get('user').id
  return c.json(write(c, (db) => {
    const p = getActiveProduct(db, id)
    const change = kind === 'entrada' ? qty : kind === 'perda' ? -qty : qty - p.stock
    if (change === 0) return p
    moveStock(db, { productId: id, qty: change, kind, userId, note })
    const summary = kind === 'entrada' ? `${arrived(qty)} de ${p.name}`
      : kind === 'perda' ? `Registrou a perda de ${qty} de ${p.name}`
        : `Corrigiu a contagem de ${p.name} de ${p.stock} para ${qty}`
    logActivity(db, { userId, kind: `stock.${kind}`, summary, refType: 'product', refId: id })
    return getProduct(db, id)
  }))
})

catalogRoutes.post('/stock-entries', async (c) => {
  const { items, note } = await body(c, stockEntryInput)
  const userId = c.get('user').id
  return c.json(write(c, (db) => {
    const names = new Map<number, string>()
    for (const { productId, qty, costCents } of items) {
      names.set(productId, getActiveProduct(db, productId).name)
      moveStock(db, { productId, qty, kind: 'entrada', userId, note })
      if (costCents !== undefined) db.prepare('UPDATE products SET cost_cents = ? WHERE id = ?').run(costCents, productId)
    }
    const total = items.reduce((n, i) => n + i.qty, 0)
    const [first] = names
    logActivity(db, names.size === 1 && first
      ? { userId, kind: 'stock.entrada', summary: `${arrived(total)} de ${first[1]}`, refType: 'product', refId: first[0] }
      : { userId, kind: 'stock.entrada', summary: `${arrived(total)} unidades de ${plural(names.size, 'produto', 'produtos')}` })
    return { ok: true as const }
  }))
})
