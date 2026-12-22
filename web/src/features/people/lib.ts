import { addDays, daysBetween, formatDayLong, today } from '@shared/dates'
import { formatMoney, plural } from '@shared/money'
import { commissionOf } from '@shared/rules'
import { fold } from '@shared/text'
import type {
  DeliveryDetail, DeliverySummary, HoldingLine, Payment, PaymentMethod, PersonDetail, PersonListItem, SettlementDetail, SettlementSummary,
} from '@shared/types'

/* ---- nomes ---- */
const titles = new Set(['dona', 'seu', 'sr', 'sr.', 'sra', 'sra.', 'tia', 'tio', 'dr', 'dr.', 'dra', 'dra.', 'vó', 'vô'])
/** Como chamar a pessoa nas frases. "Dona Maria Alves" vira "Dona Maria". */
export function firstName(name: string) {
  const [first = '', second] = name.trim().split(/\s+/)
  return second && titles.has(first.toLowerCase()) ? `${first} ${second}` : first
}

/** Busca por nome, cidade ou número, sem ligar para acento nem maiúscula. */
export function searchPeople<T extends Pick<PersonListItem, 'name' | 'city' | 'phone'>>(people: T[], query: string): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return people
  return people.filter((p) => {
    const text = `${fold(`${p.name} ${p.city ?? ''}`)} ${phoneDigits(p.phone ?? '')}`
    return words.every((w) => text.includes(w))
  })
}

/* ---- telefone ---- */
/** Só os números, com DDD e sem o 55. */
export function phoneDigits(input: string) {
  const all = input.replace(/\D/g, '')
  const local = all.length > 11 && all.startsWith('55') ? all.slice(2) : all
  return local.replace(/^0+/, '').slice(0, 11)
}
export function maskPhone(input: string) {
  const d = phoneDigits(input)
  if (d.length <= 2) return d
  const head = d.length > 10 ? 7 : 6
  return `(${d.slice(0, 2)}) ${d.slice(2, head)}${d.length > head ? `-${d.slice(head)}` : ''}`
}
export const hasPhone = (phone: string | null) => phone !== null && phoneDigits(phone).length >= 10
/** Sem número, o WhatsApp abre a lista de contatos para escolher. */
export function whatsAppUrl(phone: string | null, text: string) {
  const to = phone !== null && hasPhone(phone) ? `55${phoneDigits(phone)}` : ''
  return `https://wa.me/${to}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}

/* ---- comissão ---- */
/** "30", "12,5" ou "30%" viram pontos-base. Devolve null quando não é um número de 0 a 100. */
export function parsePercent(text: string): number | null {
  const raw = text.replace(/[%\s]/g, '').replace(',', '.')
  if (!/^\d{1,3}(\.\d{0,2})?$/.test(raw)) return null
  const bp = Math.round(Number(raw) * 100)
  return bp <= 10_000 ? bp : null
}
export const percentText = (bp: number) => String(bp / 100).replace('.', ',')
/** Sem os centavos quando o valor é redondo: "R$ 30". */
export const tidyMoney = (cents: number) => formatMoney(cents).replace(/,00$/, '')

/* ---- dias ---- */
export const dayWords = (day: string, base = today()) =>
  day.slice(0, 4) === base.slice(0, 4) ? formatDayLong(day) : `${formatDayLong(day)} de ${day.slice(0, 4)}`

export function ago(day: string, base = today()) {
  const days = daysBetween(day, base)
  if (days <= 0) return 'hoje'
  if (days === 1) return 'ontem'
  return days <= 45 ? `há ${days} dias` : `há ${Math.round(days / 30)} meses`
}

export function dueWords(dueOn: string | null, base = today()) {
  if (!dueOn) return 'sem dia de acerto'
  const diff = daysBetween(base, dueOn)
  if (diff === 0) return 'acerto hoje'
  if (diff === 1) return 'acerto amanhã'
  if (diff === -1) return 'atrasado desde ontem'
  if (diff > 30) return `acerto em ${dayWords(dueOn, base)}`
  if (diff > 0) return `acerto em ${diff} dias`
  return diff >= -30 ? `atrasado há ${-diff} dias` : `atrasado desde ${dayWords(dueOn, base)}`
}

/** O dia do próximo acerto: um prazo, um dia escolhido ou nenhum. */
export type DueChoice = { kind: 'days'; days: number } | { kind: 'date'; day: string } | { kind: 'none' }
export const dueDay = (choice: DueChoice, base: string): string | null =>
  choice.kind === 'days' ? addDays(base, choice.days) : choice.kind === 'date' ? choice.day : null
export function dueError(choice: DueChoice, base: string) {
  if (choice.kind !== 'date') return undefined
  if (!choice.day) return 'Escolha o dia no calendário.'
  return choice.day < base ? `Escolha ${dayWords(base)} ou um dia depois.` : undefined
}
export function pastDayError(day: string, base = today()) {
  if (!day) return 'Escolha o dia no calendário.'
  return day > base ? 'Esta data ainda não chegou. Escolha hoje ou um dia antes.' : undefined
}

/* ---- contas ---- */
export const products = (n: number) => plural(n, 'produto', 'produtos')
export const methodLabels: Record<PaymentMethod, string> = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão', outro: 'Outro' }

export function balanceWords(cents: number) {
  if (cents > 0) return `falta receber ${formatMoney(cents)}`
  return cents < 0 ? `tem ${formatMoney(-cents)} de crédito` : 'nada a receber'
}
export const nextDue = (holding: Pick<HoldingLine, 'dueOn'>[]) =>
  holding.reduce<string | null>((min, h) => (h.dueOn && (!min || h.dueOn < min) ? h.dueOn : min), null)

/** O dia combinado, quando é um só para tudo que está com a pessoa. */
export function agreedDay(p: Pick<PersonDetail, 'deliveries'>) {
  const days = new Set(p.deliveries.filter((d) => !d.canceled && d.remaining > 0).map((d) => d.dueOn))
  const [only = null] = days
  return days.size === 1 ? only : null
}

export const deliveryCommission = (items: { qty: number; priceCents: number; commissionBp: number }[]) =>
  items.reduce((n, i) => n + commissionOf(i.qty * i.priceCents, i.commissionBp), 0)

/** Quem tem produto primeiro, do acerto mais atrasado para o mais distante. */
export function byUrgency(a: PersonListItem, b: PersonListItem) {
  if (a.nextDueOn !== b.nextDueOn) return (a.nextDueOn ?? '9999').localeCompare(b.nextDueOn ?? '9999')
  return b.valueOutCents - a.valueOutCents
}

/* ---- história ---- */
export type HistoryEvent = { day: string; id: number } & (
  | { kind: 'delivery'; data: DeliverySummary }
  | { kind: 'settlement'; data: SettlementSummary }
  | { kind: 'payment'; data: Payment }
)
/** No mesmo dia, o costume é acertar, receber e só então deixar produtos novos. */
const order = { delivery: 0, payment: 1, settlement: 2 }
/** Uma linha do tempo só. O pagamento feito no acerto aparece dentro do próprio acerto, a menos que só ele tenha sido desfeito. */
export function buildHistory(p: Pick<PersonDetail, 'deliveries' | 'settlements' | 'payments'>): HistoryEvent[] {
  const undone = new Set(p.settlements.filter((s) => s.canceled).map((s) => s.id))
  const ownLine = (x: Payment) => x.settlementId === null || (x.canceled && !undone.has(x.settlementId))
  const events: HistoryEvent[] = [
    ...p.deliveries.map((data) => ({ kind: 'delivery' as const, day: data.deliveredOn, id: data.id, data })),
    ...p.settlements.map((data) => ({ kind: 'settlement' as const, day: data.settledOn, id: data.id, data })),
    ...p.payments.filter(ownLine).map((data) => ({ kind: 'payment' as const, day: data.paidOn, id: data.id, data })),
  ]
  return events.sort((a, b) => b.day.localeCompare(a.day) || order[a.kind] - order[b.kind] || b.id - a.id)
}

/* ---- mensagens do WhatsApp ---- */
const MAX_LINES = 25
function bullets<T>(rows: T[], line: (row: T) => string) {
  const shown = rows.slice(0, MAX_LINES).map((r) => `• ${line(r)}`)
  return rows.length > MAX_LINES ? [...shown, `• e mais ${rows.length - MAX_LINES}`] : shown
}
const compose = (blocks: (string | string[] | null | false)[]) =>
  blocks.filter((b): b is string | string[] => b !== null && b !== false && b.length > 0).map((b) => (Array.isArray(b) ? b.join('\n') : b)).join('\n\n')
const goodbye = 'Qualquer dúvida, é só me chamar.'

export function deliveryMessage(d: DeliveryDetail) {
  const commission = deliveryCommission(d.items)
  return compose([
    `Oi, ${firstName(d.person.name)}! Aqui está o que ficou com você em ${dayWords(d.deliveredOn)}:`,
    bullets(d.items, (i) => `${i.qty} ${i.product.name}, ${formatMoney(i.priceCents)} cada`),
    [
      `*Total: ${products(d.qty)}, ${formatMoney(d.valueCents)} no preço de venda*`,
      commission > 0
        ? `Se vender tudo, você fica com ${formatMoney(commission)} e me paga ${formatMoney(d.valueCents - commission)}.`
        : `Se vender tudo, você me paga ${formatMoney(d.valueCents)}.`,
    ],
    d.dueOn && `Nosso acerto: ${dayWords(d.dueOn)}.`,
    goodbye,
  ])
}

export function settlementMessage(s: SettlementDetail, holding: HoldingLine[]) {
  const sold = s.lines.filter((l) => l.sold > 0)
  const returned = s.lines.filter((l) => l.returned > 0)
  const due = nextDue(holding)
  return compose([
    `Oi, ${firstName(s.person.name)}! Este é o resumo do nosso acerto de ${dayWords(s.settledOn)}.`,
    sold.length > 0 && [`*Você vendeu ${products(s.sold)}:*`, ...bullets(sold, (l) => `${l.sold} ${l.product.name}: ${formatMoney(l.totalCents)}`)],
    returned.length > 0 && [`*Voltaram para mim:*`, ...bullets(returned, (l) => `${l.returned} ${l.product.name}`)],
    [
      ...(s.sold > 0 ? [`Total vendido: ${formatMoney(s.totalCents)}`, `Sua comissão: ${formatMoney(s.commissionCents)}`, `Minha parte: ${formatMoney(s.netCents)}`] : []),
      ...(s.paidCents > 0 ? [`Você pagou: ${formatMoney(s.paidCents)}`] : []),
      s.balanceCents > 0 ? `*Falta pagar: ${formatMoney(s.balanceCents)}*`
        : s.balanceCents < 0 ? `*Você está com ${formatMoney(-s.balanceCents)} de crédito.*` : '*Está tudo pago.*',
    ],
    holding.length > 0 ? ['*Continuam com você:*', ...bullets(holding, (h) => `${h.qty} ${h.product.name}`)]
      : s.stillHolding > 0 && `Com você agora: ${products(s.stillHolding)}.`,
    holding.length > 0 && due && `Nosso próximo acerto: ${dayWords(due)}.`,
    goodbye,
  ])
}

/** Lembrete do que está com a pessoa. Vazio quando não há nada a lembrar: a conversa abre em branco. */
export function reminderMessage(p: Pick<PersonDetail, 'name' | 'holding' | 'balanceCents'>, base = today()) {
  const due = nextDue(p.holding)
  if (p.holding.length === 0 && p.balanceCents <= 0) return ''
  return compose([
    `Oi, ${firstName(p.name)}! Tudo bem?`,
    p.holding.length > 0 && ['Estes produtos estão com você:', ...bullets(p.holding, (h) => `${h.qty} ${h.product.name}`)],
    due && (due >= base ? `Nosso acerto ficou para ${dayWords(due, base)}.` : `Nosso acerto era em ${dayWords(due, base)}. Que dia fica bom para você?`),
    p.balanceCents > 0 && `Do que já foi vendido, falta pagar ${formatMoney(p.balanceCents)}.`,
  ])
}
