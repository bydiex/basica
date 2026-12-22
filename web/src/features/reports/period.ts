import { addDays, daysBetween, endOfMonth, formatDay, formatDayLong, startOfMonth, today } from '@shared/dates'
import { formatMoney, formatMoneyShort, plural } from '@shared/money'
import type { Report } from '@shared/types'

export type Preset = 'mes' | 'mes-passado' | '3-meses' | 'ano' | 'tudo' | 'datas'
export interface Range { from: string; to: string }

export const presets: { value: Preset; label: string }[] = [
  { value: 'mes', label: 'Este mês' }, { value: 'mes-passado', label: 'Mês passado' }, { value: '3-meses', label: '3 meses' },
  { value: 'ano', label: 'Este ano' }, { value: 'tudo', label: 'Tudo' }, { value: 'datas', label: 'Escolher datas' },
]
/** "Tudo" pede desde aqui; o servidor devolve a partir da primeira venda. */
export const EARLIEST = '2000-01-01'

const monthBefore = (day: string) => startOfMonth(addDays(startOfMonth(day), -1))

export function rangeOf(preset: Exclude<Preset, 'datas'>, now = today()): Range {
  switch (preset) {
    case 'mes': return { from: startOfMonth(now), to: now }
    case 'mes-passado': return { from: monthBefore(now), to: endOfMonth(monthBefore(now)) }
    case '3-meses': return { from: monthBefore(monthBefore(now)), to: now }
    case 'ano': return { from: `${now.slice(0, 4)}-01-01`, to: now }
    case 'tudo': return { from: EARLIEST, to: now }
  }
}

const isDay = (day: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T12:00:00Z`)) && addDays(day, 0) === day

/** O que impede usar estas datas, pronto para mostrar. */
export function rangeProblem({ from, to }: Range, now = today()): string | null {
  if (!isDay(from) || !isDay(to)) return 'Escolha o primeiro e o último dia.'
  if (from > to) return 'O começo precisa vir antes do fim.'
  if (to > now) return 'O último dia pode ser no máximo hoje.'
  if (from < EARLIEST) return `Escolha um dia a partir de ${formatDay(EARLIEST)}.`
  return null
}

/** Lê o período do endereço. Endereço incompleto ou estragado vira "Este mês". */
export function readPeriod(params: URLSearchParams, now = today()): Range & { preset: Preset } {
  const preset = presets.find((p) => p.value === params.get('periodo'))?.value ?? 'mes'
  if (preset !== 'datas') return { preset, ...rangeOf(preset, now) }
  const range = { from: params.get('de') ?? '', to: params.get('ate') ?? '' }
  return rangeProblem(range, now) ? { preset: 'mes', ...rangeOf('mes', now) } : { preset, ...range }
}

export function writePeriod(preset: Preset, range: Range): Record<string, string> {
  if (preset === 'mes') return {}
  return preset === 'datas' ? { periodo: preset, de: range.from, ate: range.to } : { periodo: preset }
}

const utcFormat = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', ...options })
  return (day: string) => format.format(new Date(`${day}T12:00:00Z`))
}
export const monthName = utcFormat({ month: 'long' })
const monthShort = utcFormat({ month: 'short' })
const weekday = utcFormat({ weekday: 'long' })
const yearOf = (day: string) => day.slice(0, 4)

/** "Em dezembro", "De outubro a dezembro", "Em 2026", "Desde 12 de março", "De 3 a 15 de dezembro" */
export function periodWords({ from, to }: Range, now = today()): string {
  const thisYear = yearOf(from) === yearOf(now) && yearOf(to) === yearOf(now)
  const withYear = (words: string, day: string) => (thisYear ? words : `${words} de ${yearOf(day)}`)
  const sameMonth = from.slice(0, 7) === to.slice(0, 7)
  const wholeMonths = from === startOfMonth(from) && (to === endOfMonth(to) || to === now)

  if (wholeMonths && sameMonth) return `Em ${withYear(monthName(from), from)}`
  if (wholeMonths && from.endsWith('-01-01') && yearOf(from) === yearOf(to) && (to.endsWith('-12-31') || to === now)) return `Em ${yearOf(from)}`
  if (wholeMonths) return `De ${withYear(monthName(from), from)} a ${withYear(monthName(to), to)}`
  if (from === to) return from === now ? 'Hoje' : `Em ${withYear(formatDayLong(from), from)}`
  if (to === now) return `Desde ${withYear(formatDayLong(from), from)}`
  if (sameMonth) return `De ${Number(from.slice(8))} a ${withYear(formatDayLong(to), to)}`
  return `De ${withYear(formatDayLong(from), from)} a ${withYear(formatDayLong(to), to)}`
}

/** Dinheiro dentro de uma frase: "R$ 1.830" em vez de "R$ 1.830,00". */
export const reais = (cents: number) => formatMoney(cents).replace(/,00$/, '')

export function headline(report: Pick<Report, 'from' | 'to' | 'totals'>, now = today()): string {
  const when = periodWords(report, now)
  const { qty, netCents } = report.totals
  if (qty === 0) return `${when} você ${report.to === now ? 'ainda não vendeu' : 'não vendeu'} nada.`
  return `${when} você vendeu ${plural(qty, 'produto', 'produtos')} e recebe ${reais(netCents)}.`
}

export function comparedToBefore({ from, to, totals, previous }: Pick<Report, 'from' | 'to' | 'totals' | 'previous'>): string | null {
  if (previous.qty === 0 || totals.qty === 0) return null
  const days = daysBetween(from, to) + 1
  const before = days === 1 ? 'no dia anterior' : `nos ${days} dias anteriores`
  const diff = totals.revenueCents - previous.revenueCents
  if (diff === 0) return `Você vendeu o mesmo valor que ${before}.`
  return `Você vendeu ${reais(Math.abs(diff))} a ${diff > 0 ? 'mais' : 'menos'} que ${before}.`
}

type By = Report['bucketBy']
const bucketDay = (bucket: string, by: By) => (by === 'day' ? bucket : `${bucket}-01`)

/** Nome curto para o eixo: "12/12" ou "dez/26". */
export function bucketShort(bucket: string, by: By) {
  const day = bucketDay(bucket, by)
  return by === 'day' ? `${Number(day.slice(8))}/${day.slice(5, 7)}` : `${monthShort(day).replace('.', '')}/${day.slice(2, 4)}`
}
/** Nome completo: "sábado, 12 de dezembro" ou "dezembro de 2026". */
export function bucketLong(bucket: string, by: By) {
  const day = bucketDay(bucket, by)
  return by === 'day' ? `${weekday(day)}, ${formatDayLong(day)}` : `${monthName(day)} de ${yearOf(day)}`
}

/** Marcas redondas do eixo, de zero até passar do maior valor. */
export function axisTicks(maxCents: number): number[] {
  const rough = Math.max(maxCents, 400) / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5].map((n) => n * power).find((s) => s >= rough) ?? 10 * power
  return Array.from({ length: Math.ceil(maxCents / step) + 1 }, (_, i) => i * step)
}

/** Um só jeito de escrever em todo o eixo: "R$ 1.500" ou, com valores grandes, "R$ 15 mil". */
export const axisMoney = (maxCents: number) => (cents: number) =>
  maxCents < 1_000_000 ? reais(cents) : cents === 0 ? 'R$ 0' : cents >= 1_000_000 ? formatMoneyShort(cents)
    : `R$ ${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(cents / 100_000)} mil`
