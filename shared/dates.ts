/** Datas de negócio são 'YYYY-MM-DD' no fuso de Minas. Instantes são ISO em UTC. */
export const TIME_ZONE = 'America/Sao_Paulo'
const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })

export const today = (now: Date = new Date()) => ymd.format(now)

const asUtc = (day: string) => new Date(`${day}T12:00:00Z`)

export function addDays(day: string, days: number) {
  const d = asUtc(day)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const daysBetween = (from: string, to: string) =>
  Math.round((asUtc(to).getTime() - asUtc(from).getTime()) / 86_400_000)

export const startOfMonth = (day: string) => `${day.slice(0, 7)}-01`

export function endOfMonth(day: string) {
  const [y, m] = day.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10)
}

export const formatDay = (day: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(asUtc(day))

/** "12 de dezembro" */
export const formatDayLong = (day: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(asUtc(day))

/** "hoje", "ontem", "amanhã", "há 5 dias", "em 3 dias" ou a data */
export function relativeDay(day: string, base = today()) {
  const diff = daysBetween(base, day)
  if (diff === 0) return 'hoje'
  if (diff === -1) return 'ontem'
  if (diff === 1) return 'amanhã'
  if (diff < 0 && diff >= -30) return `há ${-diff} dias`
  if (diff > 0 && diff <= 30) return `em ${diff} dias`
  return formatDay(day)
}
