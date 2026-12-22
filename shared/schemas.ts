import { z } from 'zod'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.').refine((d) => {
  const t = Date.parse(`${d}T12:00:00Z`)
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(d)
}, 'Data inválida.').refine((d) => d >= '2000-01-01', 'Confira o ano da data.')
const id = z.number().int().positive()
const cents = z.number().int().min(0).max(100_000_000)
const qty = z.number().int().min(1, 'A quantidade precisa ser pelo menos 1.').max(100_000)
const bp = z.number().int().min(0, 'A comissão vai de 0 a 100%.').max(10_000, 'A comissão vai de 0 a 100%.')
const atMost = (max: number) => `Use no máximo ${max} letras.`
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null)
const optionalDay = day.nullish().transform((v) => v || null)
const name = (label: string) => z.string().trim().min(1, `Escreva ${label}.`).max(120, atMost(120))
export const email = z.string().trim().toLowerCase().pipe(z.email('Confira o e-mail.').max(200, atMost(200)))
export const password = z.string().min(8, 'A senha precisa de pelo menos 8 letras ou números.').max(200, atMost(200))
export const paymentMethod = z.enum(['pix', 'dinheiro', 'cartao', 'outro'])

export const loginInput = z.object({ email, password: z.string().min(1, 'Escreva a senha.').max(200, atMost(200)) })
export const setupInput = z.object({ code: z.string().trim().min(1, 'Escreva o código do primeiro acesso.'), name: name('seu nome'), email, password })
export const acceptInviteInput = z.object({ name: name('seu nome'), email, password })
export const inviteInput = z.object({ name: name('o nome da pessoa'), role: z.enum(['owner', 'member']).default('member') })
export const changePasswordInput = z.object({ current: z.string().max(200, atMost(200)).nullish(), next: password })
export const newPasswordInput = z.object({ password })
export const desktopCodeInput = z.object({ code: z.string().trim().regex(/^\d{4}$/, 'Digite os 4 números que aparecem no aplicativo.') })
export const profileInput = z.object({ name: name('seu nome') })

const productFields = {
  name: name('o nome do produto'), brand: optionalText(80), category: optionalText(60), code: optionalText(60),
  photoId: z.string().max(64).nullish().transform((v) => v || null),
  priceCents: cents,
}
export const createProductInput = z.object({
  ...productFields, costCents: cents.default(0), minStock: z.number().int().min(0).max(100_000).default(0),
  initialStock: z.number().int().min(0).max(100_000).default(0),
})
/** Só muda os campos enviados. */
export const updateProductInput = z.object({
  name: productFields.name.optional(), priceCents: cents.optional(), costCents: cents.optional(),
  minStock: z.number().int().min(0).max(100_000).optional(),
  brand: z.string().trim().max(80).nullable().optional(), category: z.string().trim().max(60).nullable().optional(),
  code: z.string().trim().max(60).nullable().optional(), photoId: z.string().max(64).nullable().optional(),
})
/** ajuste: `qty` é a contagem certa (o novo total). entrada e perda: quantidade que entrou ou saiu. */
export const stockChangeInput = z.object({
  kind: z.enum(['entrada', 'ajuste', 'perda']), qty: z.number().int().min(0).max(100_000), note: optionalText(300),
})
export const stockEntryInput = z.object({
  items: z.array(z.object({ productId: id, qty, costCents: cents.optional() })).min(1, 'Escolha pelo menos um produto.').max(200),
  note: optionalText(300),
})

export const personInput = z.object({
  name: name('o nome da pessoa'), phone: optionalText(30), city: optionalText(80), note: optionalText(500), commissionBp: bp,
})
export const updatePersonInput = z.object({
  name: name('o nome da pessoa').optional(), commissionBp: bp.optional(),
  phone: z.string().trim().max(30).nullable().optional(), city: z.string().trim().max(80).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
})

const noRepeat = (items: { productId: number }[]) => new Set(items.map((i) => i.productId)).size === items.length
export const deliveryInput = z.object({
  personId: id, deliveredOn: day, dueOn: optionalDay, note: optionalText(500),
  items: z.array(z.object({ productId: id, qty, priceCents: cents.optional(), commissionBp: bp.optional() }))
    .min(1, 'Escolha pelo menos um produto.').max(200),
}).refine((d) => noRepeat(d.items), 'O mesmo produto aparece duas vezes.')
  .refine((d) => !d.dueOn || d.dueOn >= d.deliveredOn, 'O dia do acerto precisa ser depois da entrega.')

export const settlementInput = z.object({
  personId: id, settledOn: day, note: optionalText(500),
  lines: z.array(z.object({ productId: id, sold: z.number().int().min(0).max(100_000), returned: z.number().int().min(0).max(100_000) })).max(500),
  payment: z.object({ amountCents: cents.min(1), method: paymentMethod }).nullish().transform((v) => v ?? null),
  /** nova data combinada para o que continuar com a pessoa */
  nextDueOn: optionalDay,
}).refine((s) => s.lines.some((l) => l.sold + l.returned > 0), 'Marque o que foi vendido ou devolvido.')
  .refine((s) => noRepeat(s.lines), 'O mesmo produto aparece duas vezes.')

/** Só muda o dia do acerto do que continua com a pessoa. */
export const dueInput = z.object({ dueOn: z.string({ error: 'Escolha a nova data.' }).pipe(day) })

export const directSaleInput = z.object({
  soldOn: day, customerName: optionalText(120), method: paymentMethod.default('pix'), note: optionalText(500),
  items: z.array(z.object({ productId: id, qty, priceCents: cents.optional() })).min(1, 'Escolha pelo menos um produto.').max(200),
}).refine((d) => noRepeat(d.items), 'O mesmo produto aparece duas vezes.')

export const paymentInput = z.object({
  personId: id, paidOn: day, amountCents: cents.min(1, 'Escreva o valor recebido.'), method: paymentMethod, note: optionalText(300),
})

export const settingsInput = z.object({
  storeName: name('o nome do negócio').optional(), defaultCommissionBp: bp.optional(),
  defaultDueDays: z.number().int().min(1, 'O prazo vai de 1 a 365 dias.').max(365, 'O prazo vai de 1 a 365 dias.').optional(),
  defaultMinStock: z.number().int().min(0, 'O aviso vai de 0 a 10 mil.').max(10_000, 'O aviso vai de 0 a 10 mil.').optional(),
})
export const periodQuery = z.object({ from: day, to: day }).refine((p) => p.from <= p.to, 'O começo precisa vir antes do fim.')

/** O que a tela envia (antes dos valores padrão). */
export type In<T extends z.ZodType> = z.input<T>
