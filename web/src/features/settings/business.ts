import { z } from 'zod'
import type { Settings } from '@shared/types'

/** O que a pessoa digita vira o número que a API espera. "30%", "12,5" e "12.5" valem. */
const typed = (pattern: RegExp, min: number, max: number, scale: number, message: string) => z.string().transform((text, ctx) => {
  const clean = text.replace(/[%\s]/g, '')
  const value = pattern.test(clean) ? Number(clean.replace(',', '.')) : NaN
  if (value >= min && value <= max) return Math.round(value * scale)
  ctx.addIssue({ code: 'custom', message })
  return z.NEVER
})
const whole = (min: number, max: number, message: string) => typed(/^\d+$/, min, max, 1, message)

export const businessForm = z.object({
  storeName: z.string().trim().min(1, 'Escreva o nome do negócio.').max(120),
  defaultCommissionBp: typed(/^\d+([.,]\d{1,2})?$/, 0, 100, 100, 'Escreva um número de 0 a 100.'),
  defaultDueDays: whole(1, 365, 'Escreva um número de 1 a 365.'),
  defaultMinStock: whole(0, 10_000, 'Escreva um número de 0 a 10 mil.'),
})

export const toText = (s: Settings) => ({
  storeName: s.storeName,
  defaultCommissionBp: String(s.defaultCommissionBp / 100).replace('.', ','),
  defaultDueDays: String(s.defaultDueDays),
  defaultMinStock: String(s.defaultMinStock),
})
