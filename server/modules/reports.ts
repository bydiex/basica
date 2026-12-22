import { addDays, daysBetween, startOfMonth, today } from '../../shared/dates'
import { periodQuery } from '../../shared/schemas'
import type { Report, Totals } from '../../shared/types'
import type { DB } from '../db/client'
import { parse, router, type Ctx } from '../lib/http'
import { productRef } from './catalog'

export const reportRoutes = router()

interface Period { from: string; to: string }
type ProductColumns = Parameters<typeof productRef>[0]

const DAILY_LIMIT = 62
const MONTHS_LIMIT = 120
const IDLE_DAYS = 60
const inPeriod = 's.canceled_at IS NULL AND s.sold_on BETWEEN @from AND @to'

const monthNumber = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1
const monthsIn = ({ from, to }: Period) => monthNumber(to) - monthNumber(from) + 1

/** Um período de muitos anos ("Tudo") começa na primeira venda e termina no máximo hoje. */
function fitPeriod(db: DB, asked: Period): Period {
  if (monthsIn(asked) <= MONTHS_LIMIT) return asked
  const to = asked.to > today() && asked.from <= today() ? today() : asked.to
  const first = db.prepare('SELECT MIN(sold_on) FROM sale_lines WHERE canceled_at IS NULL AND sold_on BETWEEN @from AND @to')
    .pluck().get({ from: asked.from, to }) as string | null
  return { from: first ?? startOfMonth(to), to }
}

export function totalsIn(db: DB, period: Period): Totals {
  const t = db.prepare(`
    SELECT COALESCE(SUM(s.qty), 0) AS qty, COALESCE(SUM(s.qty * s.price_cents), 0) AS revenueCents,
           COALESCE(SUM(s.commission_cents), 0) AS commissionCents, COALESCE(SUM(s.qty * s.cost_cents), 0) AS costCents
    FROM sale_lines s WHERE ${inPeriod}`).get(period) as Omit<Totals, 'netCents' | 'profitCents'>
  const netCents = t.revenueCents - t.commissionCents
  return { ...t, netCents, profitCents: netCents - t.costCents }
}

function seriesIn(db: DB, period: Period): Pick<Report, 'series' | 'bucketBy'> {
  const days = daysBetween(period.from, period.to) + 1
  const bucketBy = days <= DAILY_LIMIT ? 'day' : 'month'
  const bucket = bucketBy === 'day' ? 's.sold_on' : 'substr(s.sold_on, 1, 7)'
  const rows = db.prepare(`
    SELECT ${bucket} AS bucket, SUM(s.qty) AS qty, SUM(s.qty * s.price_cents) AS revenueCents,
           SUM(s.qty * s.price_cents - s.commission_cents) AS netCents
    FROM sale_lines s WHERE ${inPeriod} GROUP BY 1`).all(period) as Report['series']
  const found = new Map(rows.map((r) => [r.bucket, r]))
  const start = monthNumber(period.from)
  const buckets = bucketBy === 'day'
    ? Array.from({ length: days }, (_, i) => addDays(period.from, i))
    : Array.from({ length: monthsIn(period) }, (_, i) =>
        `${String(Math.floor((start + i) / 12)).padStart(4, '0')}-${String(((start + i) % 12) + 1).padStart(2, '0')}`)
  return { bucketBy, series: buckets.map((b) => found.get(b) ?? { bucket: b, qty: 0, revenueCents: 0, netCents: 0 }) }
}

function productsIn(db: DB, period: Period): Report['products'] {
  const rows = db.prepare(`
    SELECT p.id, p.name, p.brand, p.photo_id, SUM(s.qty) AS qty, SUM(s.qty * s.price_cents) AS revenueCents,
           SUM(s.qty * (s.price_cents - s.cost_cents) - s.commission_cents) AS profitCents
    FROM sale_lines s JOIN products p ON p.id = s.product_id WHERE ${inPeriod}
    GROUP BY p.id ORDER BY revenueCents DESC, qty DESC, p.name`).all(period) as
      (ProductColumns & { qty: number; revenueCents: number; profitCents: number })[]
  return rows.map((r) => ({ product: productRef(r), qty: r.qty, revenueCents: r.revenueCents, profitCents: r.profitCents }))
}

function peopleIn(db: DB, period: Period): Report['people'] {
  const rows = db.prepare(`
    SELECT pe.id, pe.name, SUM(s.qty) AS qty, SUM(s.qty * s.price_cents) AS revenueCents, SUM(s.commission_cents) AS commissionCents
    FROM sale_lines s JOIN people pe ON pe.id = s.person_id WHERE ${inPeriod}
    GROUP BY pe.id ORDER BY revenueCents DESC, qty DESC, pe.name`).all(period) as
      { id: number; name: string; qty: number; revenueCents: number; commissionCents: number }[]
  return rows.map(({ id, name, ...r }) => ({ person: { id, name }, ...r, netCents: r.revenueCents - r.commissionCents }))
}

const categoriesIn = (db: DB, period: Period) => db.prepare(`
  SELECT COALESCE(NULLIF(TRIM(p.category), ''), 'Sem categoria') AS category, SUM(s.qty) AS qty, SUM(s.qty * s.price_cents) AS revenueCents
  FROM sale_lines s JOIN products p ON p.id = s.product_id WHERE ${inPeriod}
  GROUP BY 1 COLLATE NOCASE ORDER BY revenueCents DESC, category`).all(period) as Report['categories']

const directIn = (db: DB, period: Period) => db.prepare(`
  SELECT COALESCE(SUM(s.qty), 0) AS qty, COALESCE(SUM(s.qty * s.price_cents), 0) AS revenueCents
  FROM sale_lines s WHERE ${inPeriod} AND s.source = 'direta'`).get(period) as Report['directSales']

const receivedIn = (db: DB, period: Period) => db.prepare(`
  SELECT COALESCE(SUM(amount_cents), 0) FROM payments WHERE canceled_at IS NULL AND paid_on BETWEEN @from AND @to`)
  .pluck().get(period) as number

/** Conta da última venda ou, para o que nunca vendeu, do dia em que o produto chegou. Não depende do período. */
function idleProducts(db: DB): Report['idle'] {
  const rows = db.prepare(`
    WITH held AS (
      SELECT i.product_id, SUM(i.qty - i.sold - i.returned) AS qty, SUM((i.qty - i.sold - i.returned) * i.cost_cents) AS cost
      FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id WHERE d.canceled_at IS NULL GROUP BY i.product_id
    ), last AS (SELECT product_id, MAX(sold_on) AS day FROM sale_lines WHERE canceled_at IS NULL GROUP BY product_id)
    SELECT p.id, p.name, p.brand, p.photo_id, p.stock, COALESCE(held.qty, 0) AS held, last.day AS last_sold,
           COALESCE((SELECT MIN(m.created_at) FROM stock_moves m WHERE m.product_id = p.id AND m.qty > 0), p.created_at) AS arrived_at,
           p.stock * p.cost_cents + COALESCE(held.cost, 0) AS cost
    FROM products p LEFT JOIN held ON held.product_id = p.id LEFT JOIN last ON last.product_id = p.id
    WHERE p.archived_at IS NULL AND (p.stock > 0 OR held.qty > 0)`).all() as
      (ProductColumns & { stock: number; held: number; last_sold: string | null; arrived_at: string; cost: number })[]
  const now = today()
  return rows
    .map((r) => ({
      product: productRef(r), stock: r.stock, out: r.held, costCents: r.cost,
      daysIdle: daysBetween(r.last_sold ?? today(new Date(r.arrived_at)), now),
    }))
    .filter((r) => r.daysIdle >= IDLE_DAYS)
    .sort((a, b) => b.daysIdle - a.daysIdle || b.costCents - a.costCents || a.product.id - b.product.id)
}

export function buildReport(db: DB, asked: Period): Report {
  const period = fitPeriod(db, asked)
  const days = daysBetween(period.from, period.to) + 1
  return {
    ...period,
    totals: totalsIn(db, period),
    previous: totalsIn(db, { from: addDays(period.from, -days), to: addDays(period.from, -1) }),
    receivedCents: receivedIn(db, period),
    ...seriesIn(db, period),
    products: productsIn(db, period),
    people: peopleIn(db, period),
    categories: categoriesIn(db, period),
    directSales: directIn(db, period),
    idle: idleProducts(db),
  }
}

const decimal = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')
const brazilianDay = (day: string) => day.split('-').reverse().join('/')
/** Texto começando com = + - @ viraria fórmula ao abrir no Excel. */
const text = (value: string | null) => {
  const safe = /^[=+\-@\t\r]/.test(value ?? '') ? `'${value}` : value ?? ''
  return /[";\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function buildCsv(db: DB, period: Period): string {
  const rows = db.prepare(`
    SELECT s.sold_on, p.name AS product, p.brand, pe.name AS person, s.qty, s.price_cents, s.cost_cents, s.commission_cents
    FROM sale_lines s JOIN products p ON p.id = s.product_id LEFT JOIN people pe ON pe.id = s.person_id
    WHERE ${inPeriod} ORDER BY s.sold_on, s.id`).all(period) as {
      sold_on: string; product: string; brand: string | null; person: string | null
      qty: number; price_cents: number; cost_cents: number; commission_cents: number
    }[]
  const lines = rows.map((r) => {
    const total = r.qty * r.price_cents
    const net = total - r.commission_cents
    const cost = r.qty * r.cost_cents
    return [
      brazilianDay(r.sold_on), text(r.product), text(r.brand), text(r.person ?? 'Venda minha'), r.qty,
      ...[r.price_cents, total, r.commission_cents, net, cost, net - cost].map(decimal),
    ].join(';')
  })
  const header = 'Data;Produto;Marca;Pessoa;Quantidade;Preço;Total;Comissão;Você recebe;Custo;Lucro'
  return `\uFEFF${[header, ...lines].join('\r\n')}\r\n`
}

const askedPeriod = (c: Ctx) => parse(periodQuery, { from: c.req.query('from'), to: c.req.query('to') })

reportRoutes.get('/reports', (c) => c.json(buildReport(c.get('db'), askedPeriod(c))))

reportRoutes.get('/reports/export', (c) => {
  const period = askedPeriod(c)
  return c.body(buildCsv(c.get('db'), period), 200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="vendas-${period.from}-a-${period.to}.csv"`,
  })
})
