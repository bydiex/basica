import { addDays, formatDayLong, TIME_ZONE, today } from '@shared/dates'

/** "Hoje", "Ontem", "12 de dezembro" ou "12 de dezembro de 2025" quando é de outro ano. */
export function dayTitle(day: string, base = today()) {
  if (day === base) return 'Hoje'
  if (day === addDays(base, -1)) return 'Ontem'
  return day.slice(0, 4) === base.slice(0, 4) ? formatDayLong(day) : `${formatDayLong(day)} de ${day.slice(0, 4)}`
}

const clock = new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' })
/** "Hoje, 14:32" a partir de um instante em UTC. */
export const momentTitle = (instant: string) => `${dayTitle(today(new Date(instant)))}, ${clock.format(new Date(instant))}`
