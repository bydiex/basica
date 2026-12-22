import { today } from '../../shared/dates'
import { formatMoney, plural } from '../../shared/money'
import { personInput, updatePersonInput } from '../../shared/schemas'
import type { DeliverySummary, HoldingLine, Payment, PaymentMethod, Person, PersonDetail, PersonListItem, SettlementSummary } from '../../shared/types'
import type { DB } from '../db/client'
import { ApiError, body, idParam, logActivity, nowIso, router, write } from '../lib/http'
import { collator, productRef } from './catalog'

export const peopleRoutes = router()

interface PersonRow {
  id: number; name: string; phone: string | null; city: string | null; note: string | null
  commission_bp: number; archived_at: string | null; created_at: string
}
const toPerson = (r: PersonRow): Person => ({
  id: r.id, name: r.name, phone: r.phone, city: r.city, note: r.note,
  commissionBp: r.commission_bp, archived: r.archived_at !== null, createdAt: r.created_at,
})

export function getPerson(db: DB, id: number): Person {
  const row = db.prepare('SELECT * FROM people WHERE id = ?').get(id) as PersonRow | undefined
  if (!row) throw new ApiError(404, 'not_found', 'Esta pessoa não foi encontrada. Volte e tente de novo.')
  return toPerson(row)
}

/** O que está com a pessoa agora, um produto por linha, com as partes de cada entrega da mais antiga para a mais nova. */
export function getHolding(db: DB, personId: number): HoldingLine[] {
  const rows = db.prepare(`
    SELECT i.id AS item_id, d.delivered_on, d.due_on, i.qty - i.sold - i.returned AS remaining, i.price_cents, i.commission_bp,
           p.id, p.name, p.brand, p.photo_id
    FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id JOIN products p ON p.id = i.product_id
    WHERE d.person_id = ? AND d.canceled_at IS NULL AND i.qty > i.sold + i.returned
    ORDER BY d.delivered_on, i.id`).all(personId) as {
      item_id: number; delivered_on: string; due_on: string | null; remaining: number; price_cents: number; commission_bp: number
      id: number; name: string; brand: string | null; photo_id: string | null
    }[]
  const lines = new Map<number, HoldingLine>()
  for (const r of rows) {
    let line = lines.get(r.id)
    if (!line) lines.set(r.id, line = { product: productRef(r), qty: 0, valueCents: 0, since: r.delivered_on, dueOn: null, items: [] })
    line.qty += r.remaining
    line.valueCents += r.remaining * r.price_cents
    if (r.due_on && (!line.dueOn || r.due_on < line.dueOn)) line.dueOn = r.due_on
    line.items.push({
      deliveryItemId: r.item_id, deliveredOn: r.delivered_on, remaining: r.remaining,
      priceCents: r.price_cents, commissionBp: r.commission_bp,
    })
  }
  return [...lines.values()].sort((a, b) => collator.compare(a.product.name, b.product.name))
}

/** Quanto a pessoa ainda deve. Negativo é crédito dela. */
export function getBalance(db: DB, personId: number): number {
  return db.prepare(`
    SELECT (SELECT COALESCE(SUM(qty * price_cents - commission_cents), 0) FROM sale_lines WHERE person_id = @id AND canceled_at IS NULL)
         - (SELECT COALESCE(SUM(amount_cents), 0) FROM payments WHERE person_id = @id AND canceled_at IS NULL)`)
    .pluck().get({ id: personId }) as number
}

interface PersonListRow extends PersonRow {
  items_out: number; value_out: number; next_due: string | null
  sold: number; net: number; paid: number; last_settled: string | null
}
const personListSql = `
  SELECT pe.*, COALESCE(h.items, 0) AS items_out, COALESCE(h.value, 0) AS value_out, h.next_due,
         COALESCE(s.sold, 0) AS sold, COALESCE(s.net, 0) AS net, COALESCE(pg.paid, 0) AS paid, st.last_settled
  FROM people pe
  LEFT JOIN (SELECT d.person_id, SUM(i.qty - i.sold - i.returned) AS items,
                    SUM((i.qty - i.sold - i.returned) * i.price_cents) AS value, MIN(d.due_on) AS next_due
             FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id
             WHERE d.canceled_at IS NULL AND i.qty > i.sold + i.returned GROUP BY d.person_id) h ON h.person_id = pe.id
  LEFT JOIN (SELECT person_id, SUM(qty) AS sold, SUM(qty * price_cents - commission_cents) AS net
             FROM sale_lines WHERE canceled_at IS NULL AND person_id IS NOT NULL GROUP BY person_id) s ON s.person_id = pe.id
  LEFT JOIN (SELECT person_id, SUM(amount_cents) AS paid
             FROM payments WHERE canceled_at IS NULL GROUP BY person_id) pg ON pg.person_id = pe.id
  LEFT JOIN (SELECT person_id, MAX(settled_on) AS last_settled
             FROM settlements WHERE canceled_at IS NULL GROUP BY person_id) st ON st.person_id = pe.id`

const toListItem = (r: PersonListRow): PersonListItem => ({
  ...toPerson(r), itemsOut: r.items_out, valueOutCents: r.value_out, balanceCents: r.net - r.paid, soldTotal: r.sold,
  nextDueOn: r.next_due, overdue: r.next_due !== null && r.next_due < today(), lastSettledOn: r.last_settled,
})

function getDeliveries(db: DB, personId: number): DeliverySummary[] {
  const rows = db.prepare(`
    SELECT d.id, d.delivered_on AS deliveredOn, d.due_on AS dueOn, SUM(i.qty) AS qty, SUM(i.sold) AS sold, SUM(i.returned) AS returned,
           CASE WHEN d.canceled_at IS NULL THEN SUM(i.qty - i.sold - i.returned) ELSE 0 END AS remaining, SUM(i.qty * i.price_cents) AS valueCents,
           d.canceled_at IS NOT NULL AS canceled, d.note
    FROM deliveries d JOIN delivery_items i ON i.delivery_id = d.id
    WHERE d.person_id = ? GROUP BY d.id ORDER BY d.delivered_on DESC, d.id DESC`).all(personId) as (Omit<DeliverySummary, 'canceled'> & { canceled: number })[]
  return rows.map((r) => ({ ...r, canceled: r.canceled === 1 }))
}

/** Os valores de um acerto desfeito continuam aparecendo, marcados como `canceled`. */
function getSettlements(db: DB, personId: number): SettlementSummary[] {
  const rows = db.prepare(`
    SELECT s.id, s.settled_on AS settledOn, l.sold, l.returned, COALESCE(v.total, 0) AS totalCents,
           COALESCE(v.commission, 0) AS commissionCents, COALESCE(v.total - v.commission, 0) AS netCents,
           COALESCE(pg.paid, 0) AS paidCents, s.canceled_at IS NOT NULL AS canceled
    FROM settlements s
    JOIN (SELECT settlement_id, SUM(sold) AS sold, SUM(returned) AS returned FROM settlement_lines GROUP BY settlement_id) l ON l.settlement_id = s.id
    LEFT JOIN (SELECT settlement_id, SUM(qty * price_cents) AS total, SUM(commission_cents) AS commission
               FROM sale_lines WHERE person_id = @id GROUP BY settlement_id) v ON v.settlement_id = s.id
    LEFT JOIN (SELECT settlement_id, SUM(amount_cents) AS paid
               FROM payments WHERE person_id = @id AND canceled_at IS NULL GROUP BY settlement_id) pg ON pg.settlement_id = s.id
    WHERE s.person_id = @id ORDER BY s.settled_on DESC, s.id DESC`).all({ id: personId }) as (Omit<SettlementSummary, 'canceled'> & { canceled: number })[]
  return rows.map((r) => ({ ...r, canceled: r.canceled === 1 }))
}

function getPayments(db: DB, personId: number): Payment[] {
  const rows = db.prepare('SELECT * FROM payments WHERE person_id = ? ORDER BY paid_on DESC, id DESC').all(personId) as {
    id: number; person_id: number; settlement_id: number | null; paid_on: string; amount_cents: number
    method: PaymentMethod; note: string | null; canceled_at: string | null
  }[]
  return rows.map((r) => ({
    id: r.id, personId: r.person_id, settlementId: r.settlement_id, paidOn: r.paid_on, amountCents: r.amount_cents,
    method: r.method, note: r.note, canceled: r.canceled_at !== null,
  }))
}

peopleRoutes.get('/people', (c) => {
  const archived = c.req.query('status') === 'archived'
  const rows = c.get('db').prepare(`${personListSql} WHERE pe.archived_at IS ${archived ? 'NOT NULL' : 'NULL'}`).all() as PersonListRow[]
  return c.json(rows.map(toListItem).sort((a, b) => collator.compare(a.name, b.name) || a.id - b.id))
})

peopleRoutes.get('/people/:id', (c) => {
  const db = c.get('db')
  const { id } = getPerson(db, idParam(c))
  const item = toListItem(db.prepare(`${personListSql} WHERE pe.id = ?`).get(id) as PersonListRow)
  const totals = db.prepare(`
    SELECT COALESCE(SUM(qty * price_cents), 0) AS revenueCents, COALESCE(SUM(commission_cents), 0) AS commissionCents
    FROM sale_lines WHERE person_id = ? AND canceled_at IS NULL`).get(id) as Pick<PersonDetail, 'revenueCents' | 'commissionCents'>
  return c.json({
    ...item, ...totals, holding: getHolding(db, id), deliveries: getDeliveries(db, id),
    settlements: getSettlements(db, id), payments: getPayments(db, id),
  } satisfies PersonDetail)
})

peopleRoutes.post('/people', async (c) => {
  const input = await body(c, personInput)
  const userId = c.get('user').id
  return c.json(write(c, (db) => {
    const now = nowIso()
    const id = Number(db.prepare('INSERT INTO people (name, phone, city, note, commission_bp, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(input.name, input.phone, input.city, input.note, input.commissionBp, now, now).lastInsertRowid)
    logActivity(db, { userId, kind: 'person.create', summary: `Cadastrou ${input.name}`, refType: 'person', refId: id })
    return getPerson(db, id)
  }))
})

peopleRoutes.patch('/people/:id', async (c) => {
  const id = idParam(c)
  const input = await body(c, updatePersonInput)
  const userId = c.get('user').id
  return c.json(write(c, (db) => {
    const next = { ...getPerson(db, id), ...input }
    db.prepare('UPDATE people SET name = ?, phone = ?, city = ?, note = ?, commission_bp = ?, updated_at = ? WHERE id = ?')
      .run(next.name, next.phone || null, next.city || null, next.note || null, next.commissionBp, nowIso(), id)
    logActivity(db, { userId, kind: 'person.update', summary: `Mudou os dados de ${next.name}`, refType: 'person', refId: id })
    return getPerson(db, id)
  }))
})

peopleRoutes.post('/people/:id/archive', (c) => {
  const id = idParam(c)
  const userId = c.get('user').id
  return c.json(write(c, (db) => {
    const p = getPerson(db, id)
    if (p.archived) return p
    const held = getHolding(db, id).reduce((n, l) => n + l.qty, 0)
    if (held > 0) throw new ApiError(409, 'person_in_use', `${p.name} ainda está com ${plural(held, 'produto', 'produtos')}. Faça o acerto antes de arquivar.`)
    const balance = getBalance(db, id)
    if (balance > 0) throw new ApiError(409, 'person_in_use', `Falta receber ${formatMoney(balance)} de ${p.name}. Anote o pagamento antes de arquivar.`)
    if (balance < 0) throw new ApiError(409, 'person_in_use', `${p.name} pagou ${formatMoney(-balance)} a mais. Acerte essa diferença antes de arquivar.`)
    db.prepare('UPDATE people SET archived_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id)
    logActivity(db, { userId, kind: 'person.archive', summary: `Arquivou ${p.name}`, refType: 'person', refId: id })
    return getPerson(db, id)
  }))
})

peopleRoutes.post('/people/:id/restore', (c) => {
  const id = idParam(c)
  const userId = c.get('user').id
  return c.json(write(c, (db) => {
    const p = getPerson(db, id)
    if (!p.archived) return p
    db.prepare('UPDATE people SET archived_at = NULL, updated_at = ? WHERE id = ?').run(nowIso(), id)
    logActivity(db, { userId, kind: 'person.restore', summary: `Tirou ${p.name} dos arquivados`, refType: 'person', refId: id })
    return getPerson(db, id)
  }))
})
