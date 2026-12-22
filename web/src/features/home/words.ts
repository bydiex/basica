import { daysBetween, formatDay, relativeDay, TIME_ZONE, today } from '@shared/dates'
import type { Home } from '@shared/types'
import { reais } from '../reports/period'

const clock = new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const longDay = new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long' })

export function greeting(now = new Date()) {
  const hour = Number(clock.format(now).slice(0, 2))
  return hour >= 5 && hour < 12 ? 'Bom dia' : hour >= 12 && hour < 18 ? 'Boa tarde' : 'Boa noite'
}
export function fullToday(now = new Date()) {
  const words = longDay.format(now)
  return words.charAt(0).toUpperCase() + words.slice(1)
}
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

export function comparedToLastMonth(nowCents: number, beforeCents: number, lastMonth: string): string | null {
  if (beforeCents === 0) return nowCents === 0 ? null : `Em ${lastMonth} não houve vendas`
  const diff = nowCents - beforeCents
  if (diff === 0) return `O mesmo valor de ${lastMonth}`
  return diff > 0 ? `${reais(diff)} a mais que em ${lastMonth}` : `${-diff < 200 ? 'Falta' : 'Faltam'} ${reais(-diff)} para alcançar ${lastMonth}`
}

/** "há 12 dias" ou "desde ontem" */
export function lateWords(dueOn: string, base = today()): string {
  const days = daysBetween(dueOn, base)
  return days === 1 ? 'desde ontem' : `há ${days} dias`
}

/** Quando é o acerto de quem está com produtos. */
export function dueWords(dueOn: string | null, base = today()): string {
  if (!dueOn) return 'Sem dia combinado'
  const days = daysBetween(base, dueOn)
  if (days < 0) return `Acerto atrasado ${lateWords(dueOn, base)}`
  return days <= 30 ? `Acerto ${relativeDay(dueOn, base)}` : `Acerto em ${formatDay(dueOn)}`
}

export function ago(iso: string, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'agora'
  if (minutes < 60) return `há ${minutes} min`
  const day = today(new Date(iso))
  const words = relativeDay(day, today(now))
  return words === 'hoje' || words === 'ontem' ? `${words} às ${clock.format(new Date(iso))}` : words
}

/** Enquanto não houve acerto nem venda, os números seriam todos zero: a tela ensina os primeiros passos. */
export const isStarting = ({ steps, month, lastMonth }: Pick<Home, 'steps' | 'month' | 'lastMonth'>) =>
  !steps.hasSettlement && month.qty === 0 && lastMonth.qty === 0

/** Com uma pessoa só, o acerto já abre nela. Com mais de uma, primeiro se escolhe quem. */
export const settlePath = (holders: Home['holders']) => {
  const [only, another] = holders
  return only && !another ? `/pessoas/${only.personId}/acerto` : '/pessoas'
}
