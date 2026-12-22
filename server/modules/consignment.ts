import type { z } from 'zod'
import { formatDay, formatDayLong, today } from '../../shared/dates'
import { formatMoney, plural } from '../../shared/money'
import { allocate } from '../../shared/rules'
import { deliveryInput, dueInput, paymentInput, settlementInput } from '../../shared/schemas'
import type { DeliveryDetail, HoldingLine, Payment, PaymentMethod, Person, SettlementDetail } from '../../shared/types'
import type { DB } from '../db/client'
import { ApiError, body, idParam, logActivity, notFound, nowIso, router, write } from '../lib/http'
import { moveStock } from '../lib/stock'
import { productRef } from './catalog'
import { getBalance, getHolding, getPerson } from './people'

export const consignmentRoutes = router()

consignmentRoutes.post('/deliveries', async (c) => {
  const input = await body(c, deliveryInput)
  return c.json(write(c, (db) => createDelivery(db, c.get('user').id, input)))
})
consignmentRoutes.get('/deliveries/:id', (c) => c.json(getDelivery(c.get('db'), idParam(c))))
consignmentRoutes.post('/deliveries/:id/cancel', (c) => c.json(write(c, (db) => cancelDelivery(db, c.get('user').id, idParam(c)))))

consignmentRoutes.get('/people/:id/holding', (c) => c.json(getHolding(c.get('db'), getPerson(c.get('db'), idParam(c)).id)))

consignmentRoutes.post('/people/:id/due', async (c) => {
  const { dueOn } = await body(c, dueInput)
  return c.json(write(c, (db) => changeDue(db, c.get('user').id, idParam(c), dueOn)))
})

consignmentRoutes.post('/settlements', async (c) => {
  const input = await body(c, settlementInput)
  return c.json(write(c, (db) => createSettlement(db, c.get('user').id, input)))
})
consignmentRoutes.get('/settlements/:id', (c) => c.json(getSettlement(c.get('db'), idParam(c))))
consignmentRoutes.post('/settlements/:id/cancel', (c) => c.json(write(c, (db) => cancelSettlement(db, c.get('user').id, idParam(c)))))

consignmentRoutes.post('/payments', async (c) => {
  const input = await body(c, paymentInput)
  return c.json(write(c, (db) => createPayment(db, c.get('user').id, input)))
})
consignmentRoutes.post('/payments/:id/cancel', (c) => c.json(write(c, (db) => cancelPayment(db, c.get('user').id, idParam(c)))))

export function assertNotFuture(day: string, field: string) {
  if (day <= today()) return
  const message = 'Esta data ainda não chegou. Escolha hoje ou um dia antes.'
  throw new ApiError(400, 'future_date', message, { [field]: message })
}

interface HomeProduct { id: number; name: string; stock: number; price_cents: number; cost_cents: number; archived_at: string | null }

/** Junta cada item ao seu produto e recusa tudo se algum estiver arquivado ou faltar em casa, contando todos de uma vez. */
export function takeableItems<T extends { productId: number; qty: number }>(db: DB, items: T[]): (T & { product: HomeProduct })[] {
  const find = db.prepare('SELECT id, name, stock, price_cents, cost_cents, archived_at FROM products WHERE id = ?')
  const archived: Record<string, string> = {}
  const missing: Record<string, string> = {}
  const found = items.map((item) => {
    const product = find.get(item.productId) as HomeProduct | undefined
    if (!product) throw notFound('Este produto')
    const { name, stock } = product
    if (product.archived_at) archived[`items.${product.id}`] = `${name} está nos arquivados.`
    else if (stock < item.qty) missing[`items.${product.id}`] = stock === 0 ? `Não há ${name} em casa.` : `Só há ${stock} de ${name} em casa.`
    return { ...item, product }
  })
  const refuse = (code: string, fields: Record<string, string>, hint: string) => {
    if (Object.keys(fields).length) throw new ApiError(409, code, `${Object.values(fields).join(' ')} ${hint}`, fields)
  }
  refuse('archived', archived, 'Tire de lá para usar de novo.')
  refuse('not_enough_stock', missing, 'Diminua a quantidade ou registre o que chegou.')
  return found
}

/** Frase com o que impede desfazer porque o produto foi arquivado depois. */
export function archivedProblem(db: DB, productIds: number[]): string | null {
  const names = db.prepare('SELECT name FROM products WHERE archived_at IS NOT NULL AND id IN (SELECT value FROM json_each(?)) ORDER BY name')
    .pluck().all(JSON.stringify(productIds)) as string[]
  return names.length ? `Está nos arquivados: ${names.join(', ')}. Tire de lá antes de desfazer.` : null
}

const personArchived = (person: Person) => `${person.name} está nos arquivados. Tire de lá antes de continuar.`
function assertActive(person: Person) {
  if (person.archived) throw new ApiError(409, 'archived', personArchived(person))
}

const products = (qty: number) => plural(qty, 'produto', 'produtos')
const outcome = (sold: number, returned: number) =>
  [sold && plural(sold, 'vendido', 'vendidos'), returned && plural(returned, 'devolvido', 'devolvidos')].filter(Boolean).join(', ')

function createDelivery(db: DB, userId: number, input: z.output<typeof deliveryInput>): DeliveryDetail {
  assertNotFuture(input.deliveredOn, 'deliveredOn')
  const person = getPerson(db, input.personId)
  assertActive(person)
  const items = takeableItems(db, input.items)

  const id = Number(db.prepare('INSERT INTO deliveries (person_id, delivered_on, due_on, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(person.id, input.deliveredOn, input.dueOn, input.note, userId, nowIso()).lastInsertRowid)
  const addItem = db.prepare('INSERT INTO delivery_items (delivery_id, product_id, qty, price_cents, cost_cents, commission_bp) VALUES (?, ?, ?, ?, ?, ?)')
  for (const { product, qty, priceCents, commissionBp } of items) {
    addItem.run(id, product.id, qty, priceCents ?? product.price_cents, product.cost_cents, commissionBp ?? person.commissionBp)
    moveStock(db, { productId: product.id, qty: -qty, kind: 'entrega', userId, refType: 'delivery', refId: id })
  }
  const delivery = getDelivery(db, id)
  logActivity(db, { userId, kind: 'delivery.create', summary: `Entregou ${products(delivery.qty)} para ${person.name}`, refType: 'delivery', refId: id })
  return delivery
}

function getDelivery(db: DB, id: number): DeliveryDetail {
  const d = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(id) as
    { person_id: number; delivered_on: string; due_on: string | null; note: string | null; canceled_at: string | null } | undefined
  if (!d) throw new ApiError(404, 'not_found', 'Esta entrega não foi encontrada. Volte e tente de novo.')
  const rows = db.prepare(`
    SELECT i.id AS item_id, i.qty, i.sold, i.returned, i.price_cents, i.commission_bp, p.id, p.name, p.brand, p.photo_id
    FROM delivery_items i JOIN products p ON p.id = i.product_id WHERE i.delivery_id = ? ORDER BY i.id`).all(id) as {
      item_id: number; qty: number; sold: number; returned: number; price_cents: number; commission_bp: number
      id: number; name: string; brand: string | null; photo_id: string | null
    }[]
  const canceled = d.canceled_at !== null
  const items = rows.map((r) => ({
    id: r.item_id, product: productRef(r), qty: r.qty, sold: r.sold, returned: r.returned,
    remaining: canceled ? 0 : r.qty - r.sold - r.returned, priceCents: r.price_cents, commissionBp: r.commission_bp,
  }))
  const sum = (of: (i: (typeof items)[number]) => number) => items.reduce((n, i) => n + of(i), 0)
  const sold = sum((i) => i.sold)
  const returned = sum((i) => i.returned)
  return {
    id, deliveredOn: d.delivered_on, dueOn: d.due_on, note: d.note, canceled, sold, returned,
    qty: sum((i) => i.qty), remaining: sum((i) => i.remaining), valueCents: sum((i) => i.qty * i.priceCents),
    person: getPerson(db, d.person_id), items, canCancel: !canceled && sold + returned === 0,
  }
}

function cancelDelivery(db: DB, userId: number, id: number): DeliveryDetail {
  const delivery = getDelivery(db, id)
  if (delivery.canceled) return delivery
  if (!delivery.canCancel)
    throw new ApiError(409, 'already_settled', 'Parte desta entrega já foi vendida ou devolvida. Desfaça o acerto primeiro.')
  db.prepare('UPDATE deliveries SET canceled_at = ? WHERE id = ?').run(nowIso(), id)
  for (const { product, qty } of delivery.items)
    moveStock(db, { productId: product.id, qty, kind: 'cancelamento', userId, refType: 'delivery', refId: id })
  logActivity(db, {
    userId, kind: 'delivery.cancel', refType: 'delivery', refId: id,
    summary: `Desfez a entrega de ${products(delivery.qty)} para ${delivery.person.name}`,
  })
  return getDelivery(db, id)
}

/** Combina outro dia para tudo o que ainda está com a pessoa, sem vender nem devolver nada. */
function changeDue(db: DB, userId: number, personId: number, dueOn: string): HoldingLine[] {
  if (dueOn < today()) {
    const message = 'Este dia já passou. Escolha hoje ou um dia depois.'
    throw new ApiError(400, 'past_date', message, { dueOn: message })
  }
  const person = getPerson(db, personId)
  assertActive(person)
  const open = db.prepare(`SELECT d.id FROM deliveries d WHERE d.person_id = ? AND d.canceled_at IS NULL
    AND EXISTS (SELECT 1 FROM delivery_items i WHERE i.delivery_id = d.id AND i.qty > i.sold + i.returned)`).pluck().all(person.id) as number[]
  if (open.length === 0)
    throw new ApiError(409, 'nothing_held', `${person.name} não está com nenhum produto agora, então não há acerto para combinar.`)
  const setDue = db.prepare('UPDATE deliveries SET due_on = ? WHERE id = ?')
  // Se um acerto anterior for desfeito, a data que volta é esta, mesmo quando ela é igual à que ele tinha deixado.
  const setPrevious = db.prepare('UPDATE settlement_due_changes SET previous_due_on = ? WHERE delivery_id = ?')
  for (const id of open) {
    setDue.run(dueOn, id)
    setPrevious.run(dueOn, id)
  }
  logActivity(db, {
    userId, kind: 'due.change', refType: 'person', refId: person.id,
    summary: `Combinou o acerto com ${person.name} para ${formatDayLong(dueOn)}`,
  })
  return getHolding(db, person.id)
}

function createSettlement(db: DB, userId: number, input: z.output<typeof settlementInput>): SettlementDetail {
  assertNotFuture(input.settledOn, 'settledOn')
  if (input.nextDueOn && input.nextDueOn < input.settledOn) {
    const message = 'O próximo acerto precisa ser depois deste.'
    throw new ApiError(400, 'invalid', message, { nextDueOn: message })
  }
  const person = getPerson(db, input.personId)
  const lines = heldLines(db, person, input.lines.filter((l) => l.sold + l.returned > 0))
  for (const { product, since } of lines)
    if (since > input.settledOn) {
      const message = `${product.name} foi entregue em ${formatDay(since)}. Escolha este dia ou um depois.`
      throw new ApiError(400, 'before_delivery', message, { settledOn: message })
    }

  const now = nowIso()
  const id = Number(db.prepare('INSERT INTO settlements (person_id, settled_on, note, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(person.id, input.settledOn, input.note, userId, now).lastInsertRowid)
  const updateItem = db.prepare('UPDATE delivery_items SET sold = sold + ?, returned = returned + ? WHERE id = ?')
  const addLine = db.prepare('INSERT INTO settlement_lines (settlement_id, delivery_item_id, product_id, sold, returned) VALUES (?, ?, ?, ?, ?)')
  const addSale = db.prepare(`
    INSERT INTO sale_lines (source, settlement_id, delivery_item_id, person_id, product_id, sold_on, qty, price_cents, cost_cents, commission_cents, created_at)
    SELECT 'acerto', ?, id, ?, product_id, ?, ?, price_cents, cost_cents, ?, ? FROM delivery_items WHERE id = ?`)
  for (const { product, items, sold, returned } of lines) {
    for (const a of allocate(items, sold, returned)) {
      updateItem.run(a.sold, a.returned, a.deliveryItemId)
      addLine.run(id, a.deliveryItemId, product.id, a.sold, a.returned)
      if (a.sold) addSale.run(id, person.id, input.settledOn, a.sold, a.commissionCents, now, a.deliveryItemId)
    }
    moveStock(db, { productId: product.id, qty: returned, kind: 'devolucao', userId, refType: 'settlement', refId: id })
  }
  if (input.payment)
    addPayment(db, userId, { ...input.payment, personId: person.id, settlementId: id, paidOn: input.settledOn, note: null })
  if (input.nextDueOn) {
    db.prepare(`INSERT INTO settlement_due_changes (settlement_id, delivery_id, previous_due_on, next_due_on)
      SELECT ?, d.id, d.due_on, ? FROM deliveries d WHERE d.person_id = ? AND d.canceled_at IS NULL
      AND EXISTS (SELECT 1 FROM delivery_items i WHERE i.delivery_id = d.id AND i.qty > i.sold + i.returned)`)
      .run(id, input.nextDueOn, person.id)
    db.prepare('UPDATE deliveries SET due_on = c.next_due_on FROM settlement_due_changes c WHERE c.delivery_id = deliveries.id AND c.settlement_id = ?').run(id)
  }

  const settlement = getSettlement(db, id)
  logActivity(db, {
    userId, kind: 'settlement.create', refType: 'settlement', refId: id,
    summary: `Fez o acerto de ${person.name}: ${outcome(settlement.sold, settlement.returned)}`,
  })
  return settlement
}

/** Junta cada linha ao que a pessoa tem do produto e recusa se passar disso, contando todos de uma vez. */
function heldLines(db: DB, person: Person, lines: { productId: number; sold: number; returned: number }[]) {
  const holding = new Map(getHolding(db, person.id).map((h) => [h.product.id, h]))
  const fields: Record<string, string> = {}
  const held = lines.flatMap((line) => {
    const h = holding.get(line.productId)
    if (h && line.sold + line.returned <= h.qty) return [{ ...h, sold: line.sold, returned: line.returned }]
    const name = h?.product.name ?? db.prepare('SELECT name FROM products WHERE id = ?').pluck().get(line.productId) as string | undefined
    if (!name) throw notFound('Este produto')
    fields[`lines.${line.productId}`] = h
      ? `${person.name} só tem ${h.qty} de ${name}.`
      : `${person.name} não tem ${name} agora.`
    return []
  })
  if (held.length < lines.length)
    throw new ApiError(409, 'more_than_held', `${Object.values(fields).join(' ')} Confira o que vendeu e o que voltou.`, fields)
  return held
}

function getSettlement(db: DB, id: number): SettlementDetail {
  const s = db.prepare('SELECT * FROM settlements WHERE id = ?').get(id) as
    { person_id: number; settled_on: string; note: string | null; canceled_at: string | null } | undefined
  if (!s) throw new ApiError(404, 'not_found', 'Este acerto não foi encontrado. Volte e tente de novo.')
  const rows = db.prepare(`
    SELECT p.id, p.name, p.brand, p.photo_id, SUM(l.sold) AS sold, SUM(l.returned) AS returned,
           COALESCE(SUM(v.qty * v.price_cents), 0) AS total, COALESCE(SUM(v.commission_cents), 0) AS commission
    FROM settlement_lines l JOIN products p ON p.id = l.product_id
    LEFT JOIN sale_lines v ON v.settlement_id = l.settlement_id AND v.delivery_item_id = l.delivery_item_id
    WHERE l.settlement_id = ? GROUP BY p.id ORDER BY MIN(l.id)`).all(id) as {
      id: number; name: string; brand: string | null; photo_id: string | null
      sold: number; returned: number; total: number; commission: number
    }[]
  const person = getPerson(db, s.person_id)
  const payments = (db.prepare('SELECT * FROM payments WHERE settlement_id = ? ORDER BY id').all(id) as PaymentRow[]).map(toPayment)
  const lines = rows.map((r) => ({
    product: productRef(r), sold: r.sold, returned: r.returned, totalCents: r.total, commissionCents: r.commission,
  }))
  const sum = (key: 'sold' | 'returned' | 'totalCents' | 'commissionCents') => lines.reduce((n, l) => n + l[key], 0)
  const canceled = s.canceled_at !== null
  return {
    id, settledOn: s.settled_on, note: s.note, canceled, person, lines, payments,
    sold: sum('sold'), returned: sum('returned'), totalCents: sum('totalCents'), commissionCents: sum('commissionCents'),
    netCents: sum('totalCents') - sum('commissionCents'),
    paidCents: payments.reduce((n, p) => n + (p.canceled ? 0 : p.amountCents), 0),
    stillHolding: getHolding(db, person.id).reduce((n, h) => n + h.qty, 0),
    balanceCents: getBalance(db, person.id),
    canCancel: !canceled && !cancelProblem(db, person, id),
  }
}

/** O que impede desfazer o acerto agora, em uma frase pronta. */
function cancelProblem(db: DB, person: Person, settlementId: number): string | null {
  if (person.archived) return personArchived(person)
  const lines = db.prepare(`
    SELECT p.id, p.name, p.stock, SUM(l.returned) AS returned
    FROM settlement_lines l JOIN products p ON p.id = l.product_id WHERE l.settlement_id = ? GROUP BY p.id ORDER BY p.name`)
    .all(settlementId) as { id: number; name: string; stock: number; returned: number }[]
  const gone = lines.filter((l) => l.stock < l.returned).map((l) => `${l.name} (voltaram ${l.returned}, em casa há ${l.stock})`)
  if (gone.length) return `O que voltou neste acerto já saiu de casa: ${gone.join(', ')}. Desfaça a saída antes de desfazer o acerto.`
  return archivedProblem(db, lines.map((l) => l.id))
}

function cancelSettlement(db: DB, userId: number, id: number): SettlementDetail {
  const settlement = getSettlement(db, id)
  if (settlement.canceled) return settlement
  const problem = cancelProblem(db, settlement.person, id)
  if (problem) throw new ApiError(409, 'cannot_cancel', problem)
  const now = nowIso()
  db.prepare(`UPDATE delivery_items SET sold = delivery_items.sold - l.sold, returned = delivery_items.returned - l.returned
    FROM settlement_lines l WHERE l.delivery_item_id = delivery_items.id AND l.settlement_id = ?`).run(id)
  for (const { product, returned } of settlement.lines)
    moveStock(db, { productId: product.id, qty: -returned, kind: 'cancelamento', userId, refType: 'settlement', refId: id })
  // Só volta a data que este acerto deixou; se outra foi combinada depois, ela vale.
  db.prepare(`UPDATE deliveries SET due_on = c.previous_due_on FROM settlement_due_changes c
    WHERE c.delivery_id = deliveries.id AND c.settlement_id = ? AND deliveries.due_on = c.next_due_on`).run(id)
  db.prepare('UPDATE settlements SET canceled_at = ? WHERE id = ?').run(now, id)
  for (const table of ['sale_lines', 'payments'])
    db.prepare(`UPDATE ${table} SET canceled_at = ? WHERE settlement_id = ? AND canceled_at IS NULL`).run(now, id)
  logActivity(db, {
    userId, kind: 'settlement.cancel', refType: 'settlement', refId: id,
    summary: `Desfez o acerto de ${settlement.person.name}: ${outcome(settlement.sold, settlement.returned)}`,
  })
  return getSettlement(db, id)
}

interface PaymentRow {
  id: number; person_id: number; settlement_id: number | null; paid_on: string; amount_cents: number
  method: PaymentMethod; note: string | null; canceled_at: string | null
}
const toPayment = (r: PaymentRow): Payment => ({
  id: r.id, personId: r.person_id, settlementId: r.settlement_id, paidOn: r.paid_on, amountCents: r.amount_cents,
  method: r.method, note: r.note, canceled: r.canceled_at !== null,
})

function getPayment(db: DB, id: number): Payment {
  const row = db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as PaymentRow | undefined
  if (!row) throw notFound('Este pagamento')
  return toPayment(row)
}

function addPayment(db: DB, userId: number, p: Omit<Payment, 'id' | 'canceled'>): number {
  return Number(db.prepare(`INSERT INTO payments (person_id, settlement_id, paid_on, amount_cents, method, note, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(p.personId, p.settlementId, p.paidOn, p.amountCents, p.method, p.note, userId, nowIso()).lastInsertRowid)
}

function createPayment(db: DB, userId: number, input: z.output<typeof paymentInput>): Payment {
  assertNotFuture(input.paidOn, 'paidOn')
  const person = getPerson(db, input.personId)
  assertActive(person)
  const id = addPayment(db, userId, { ...input, settlementId: null })
  logActivity(db, {
    userId, kind: 'payment.create', refType: 'person', refId: person.id, summary: `${person.name} pagou ${formatMoney(input.amountCents)}`,
  })
  return getPayment(db, id)
}

function cancelPayment(db: DB, userId: number, id: number): Payment {
  const payment = getPayment(db, id)
  if (payment.canceled) return payment
  const person = getPerson(db, payment.personId)
  assertActive(person)
  db.prepare('UPDATE payments SET canceled_at = ? WHERE id = ?').run(nowIso(), id)
  logActivity(db, {
    userId, kind: 'payment.cancel', refType: 'person', refId: person.id,
    summary: `Desfez o pagamento de ${formatMoney(payment.amountCents)} de ${person.name}`,
  })
  return getPayment(db, id)
}
