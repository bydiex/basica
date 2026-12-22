import { expect, it } from 'vitest'
import { paymentInput } from './schemas'

it('recusa data que não existe e ano digitado pela metade', () => {
  const on = (paidOn: string) => paymentInput.safeParse({ personId: 1, paidOn, amountCents: 100, method: 'pix' }).success
  expect(['2026-12-22', '2024-02-29', '2000-01-01'].map(on)).toEqual([true, true, true])
  expect(['0026-12-22', '1999-12-31', '2026-02-29', '2026-13-01', '22/12/2026'].map(on)).toEqual([false, false, false, false, false])
})
