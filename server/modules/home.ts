import { addDays, endOfMonth, startOfMonth, today } from '../../shared/dates'
import type { Activity, Home } from '../../shared/types'
import type { DB } from '../db/client'
import { router } from '../lib/http'
import { photoUrl } from './catalog'
import { totalsIn } from './reports'

export const homeRoutes = router()

const RECENT = 8
const remaining = 'i.qty - i.sold - i.returned'
const openItems = `
  FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id JOIN people pe ON pe.id = d.person_id
  WHERE d.canceled_at IS NULL AND i.qty > i.sold + i.returned`

function holdersNow(db: DB): Home['holders'] {
  const rows = db.prepare(`
    SELECT pe.id AS personId, pe.name, SUM(${remaining}) AS qty, SUM((${remaining}) * i.price_cents) AS valueCents, MIN(d.due_on) AS nextDueOn
    ${openItems} GROUP BY pe.id ORDER BY qty DESC, valueCents DESC, pe.name`).all() as Omit<Home['holders'][number], 'overdue'>[]
  const now = today()
  return rows.map((r) => ({ ...r, overdue: r.nextDueOn !== null && r.nextDueOn < now }))
}

const overdueNow = (db: DB) => db.prepare(`
  SELECT pe.id AS personId, pe.name, MIN(d.due_on) AS dueOn, SUM(${remaining}) AS qty
  ${openItems} AND d.due_on < ? GROUP BY pe.id ORDER BY dueOn, qty DESC, pe.name`).all(today()) as Home['overdue']

function lowStockNow(db: DB): Home['lowStock'] {
  const rows = db.prepare(`
    SELECT id AS productId, name, photo_id AS photoId, stock, min_stock AS minStock FROM products
    WHERE archived_at IS NULL AND min_stock > 0 AND stock <= min_stock
    ORDER BY stock, min_stock DESC, name`).all() as (Omit<Home['lowStock'][number], 'photoUrl'> & { photoId: string | null })[]
  return rows.map(({ photoId, ...r }) => ({ ...r, photoUrl: photoUrl(photoId) }))
}

/** O crédito de uma pessoa não diminui o que as outras devem. */
const toReceive = (db: DB) => db.prepare(`
  SELECT COALESCE(SUM(MAX(balance, 0)), 0) FROM (
    SELECT SUM(cents) AS balance FROM (
      SELECT person_id, qty * price_cents - commission_cents AS cents FROM sale_lines WHERE canceled_at IS NULL AND person_id IS NOT NULL
      UNION ALL SELECT person_id, -amount_cents FROM payments WHERE canceled_at IS NULL
    ) GROUP BY person_id)`).pluck().get() as number

function firstSteps(db: DB): Home['steps'] {
  const has = (from: string) => db.prepare(`SELECT EXISTS (SELECT 1 FROM ${from})`).pluck().get() === 1
  return {
    hasProduct: has('products WHERE archived_at IS NULL'), hasPerson: has('people WHERE archived_at IS NULL'),
    hasDelivery: has('deliveries WHERE canceled_at IS NULL'), hasSettlement: has('settlements WHERE canceled_at IS NULL'),
  }
}

export function buildHome(db: DB): Home {
  const monthStart = startOfMonth(today())
  const lastMonthEnd = addDays(monthStart, -1)
  const holders = holdersNow(db)
  const atHome = db.prepare(`
    SELECT COALESCE(SUM(stock), 0) AS home, COALESCE(SUM(stock * price_cents), 0) AS homeValueCents, COUNT(*) AS products
    FROM products WHERE archived_at IS NULL`).get() as Pick<Home['stock'], 'home' | 'homeValueCents' | 'products'>
  return {
    stock: {
      ...atHome, out: holders.reduce((n, h) => n + h.qty, 0), outValueCents: holders.reduce((n, h) => n + h.valueCents, 0),
    },
    holders,
    month: totalsIn(db, { from: monthStart, to: endOfMonth(monthStart) }),
    lastMonth: totalsIn(db, { from: startOfMonth(lastMonthEnd), to: lastMonthEnd }),
    toReceiveCents: toReceive(db),
    overdue: overdueNow(db),
    lowStock: lowStockNow(db),
    recent: db.prepare(`
      SELECT a.id, a.kind, a.summary, u.name AS userName, a.ref_type AS refType, a.ref_id AS refId, a.created_at AS createdAt
      FROM activity a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ?`).all(RECENT) as Activity[],
    steps: firstSteps(db),
  }
}

homeRoutes.get('/home', (c) => c.json(buildHome(c.get('db'))))
