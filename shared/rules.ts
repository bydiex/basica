/**
 * Regras do acerto. Servidor e tela usam estas mesmas funções, então a prévia
 * que aparece na tela é exatamente o que será gravado.
 */
export const commissionOf = (totalCents: number, commissionBp: number) =>
  Math.round((totalCents * commissionBp) / 10_000)

/** Uma parte de uma entrega que ainda está com a pessoa. */
export interface OpenItem {
  deliveryItemId: number
  deliveredOn: string
  /** quanto ainda está com a pessoa */
  remaining: number
  priceCents: number
  commissionBp: number
}

export interface Allocation {
  deliveryItemId: number
  sold: number
  returned: number
  priceCents: number
  totalCents: number
  commissionCents: number
}

export class RuleError extends Error {
  constructor(public code: string, message: string) {
    super(message)
    this.name = 'RuleError'
  }
}

/** O mais antigo sai primeiro. Primeiro baixa os vendidos, depois os devolvidos. */
export function allocate(items: OpenItem[], sold: number, returned: number): Allocation[] {
  if (!Number.isInteger(sold) || !Number.isInteger(returned) || sold < 0 || returned < 0)
    throw new RuleError('invalid_quantity', 'As quantidades precisam ser números inteiros.')
  const available = items.reduce((n, i) => n + i.remaining, 0)
  if (sold + returned > available)
    throw new RuleError('more_than_held', 'Vendidos e devolvidos passam do que está com a pessoa.')

  const queue = [...items].sort((a, b) => a.deliveredOn.localeCompare(b.deliveredOn) || a.deliveryItemId - b.deliveryItemId)
  let toSell = sold
  let toReturn = returned
  const out: Allocation[] = []
  for (const item of queue) {
    const s = Math.min(toSell, item.remaining)
    toSell -= s
    const r = Math.min(toReturn, item.remaining - s)
    toReturn -= r
    if (s + r === 0) continue
    const totalCents = s * item.priceCents
    out.push({
      deliveryItemId: item.deliveryItemId, sold: s, returned: r, priceCents: item.priceCents,
      totalCents, commissionCents: commissionOf(totalCents, item.commissionBp),
    })
  }
  return out
}

export interface SettlementTotals {
  sold: number
  returned: number
  totalCents: number
  commissionCents: number
  /** o que a pessoa paga para a dona: total - comissão */
  netCents: number
}

export function settlementTotals(lines: { items: OpenItem[]; sold: number; returned: number }[]): SettlementTotals {
  const t = { sold: 0, returned: 0, totalCents: 0, commissionCents: 0, netCents: 0 }
  for (const line of lines)
    for (const a of allocate(line.items, line.sold, line.returned)) {
      t.sold += a.sold
      t.returned += a.returned
      t.totalCents += a.totalCents
      t.commissionCents += a.commissionCents
    }
  t.netCents = t.totalCents - t.commissionCents
  return t
}
