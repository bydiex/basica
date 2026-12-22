import { addDays, startOfMonth, today } from '@shared/dates'

export type Period = '30dias' | 'mes' | 'mes-passado' | 'tudo' | 'datas'
export const PERIODS: { value: Period; label: string }[] = [
  { value: '30dias', label: 'Últimos 30 dias' }, { value: 'mes', label: 'Este mês' }, { value: 'mes-passado', label: 'Mês passado' },
  { value: 'tudo', label: 'Tudo' }, { value: 'datas', label: 'Escolher datas' },
]
export const DEFAULT_PERIOD: Period = '30dias'
export const asPeriod = (text: string | null): Period => PERIODS.find((p) => p.value === text)?.value ?? DEFAULT_PERIOD

const isDay = (text: string | null): text is string => /^\d{4}-\d{2}-\d{2}$/.test(text ?? '')

export function periodRange(period: Period, from: string | null = null, to: string | null = null, base = today()): { from?: string; to?: string } {
  switch (period) {
    case '30dias': return { from: addDays(base, -29) }
    case 'mes': return { from: startOfMonth(base) }
    case 'mes-passado': {
      const last = addDays(startOfMonth(base), -1)
      return { from: startOfMonth(last), to: last }
    }
    case 'tudo': return {}
    case 'datas': return { ...(isDay(from) && { from }), ...(isDay(to) && { to }) }
  }
}
