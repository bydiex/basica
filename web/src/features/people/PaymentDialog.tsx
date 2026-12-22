import { useId, useState } from 'react'
import { today } from '@shared/dates'
import { formatMoney } from '@shared/money'
import type { In, paymentInput } from '@shared/schemas'
import type { Payment, PaymentMethod, PersonDetail } from '@shared/types'
import { useSave } from '@/api/client'
import { Button, Dialog, Field, MoneyInput, Notice, toast, toastError } from '@/ui'
import { balanceWords, firstName, pastDayError } from './lib'
import { capital, DayInput, MethodChips } from './parts'

export function PaymentDialog({ person, open, onClose }: { person: PersonDetail; open: boolean; onClose: () => void }) {
  const form = useId()
  const who = firstName(person.name)
  const [owed] = useState(person.balanceCents)
  const [amount, setAmount] = useState<number | null>(owed > 0 ? owed : null)
  const [method, setMethod] = useState<PaymentMethod>('pix')
  const [day, setDay] = useState(today)
  const [missing, setMissing] = useState(false)
  const save = useSave<Payment, In<typeof paymentInput>>('POST', '/payments')
  const undo = useSave<Payment, number>('POST', (id) => `/payments/${id}/cancel`, () => undefined)
  const dayError = pastDayError(day)

  const submit = async () => {
    setMissing(!amount)
    if (!amount || dayError) return
    try {
      const paid = await save.mutateAsync({ personId: person.id, paidOn: day, amountCents: amount, method })
      toast(`Pagamento de ${formatMoney(paid.amountCents)} anotado.`, {
        action: { label: 'Desfazer', run: () => void undo.mutateAsync(paid.id).then(() => toast('Pagamento desfeito.'), toastError) },
      })
      onClose()
    } catch { /* a mensagem aparece na janela */ }
  }

  return (
    <Dialog open={open} onClose={onClose} title={`Quanto ${who} pagou?`}
      footer={<><Button variant="secondary" onClick={onClose}>Voltar</Button><Button type="submit" form={form} busy={save.isPending}>Anotar pagamento</Button></>}>
      <form id={form} className="stack gap-3" noValidate onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <p className="muted">{owed > 0 ? `Hoje ${balanceWords(owed)} de ${who}.` : owed < 0 ? `${who} ${balanceWords(owed)}.` : `${who} não deve nada agora. Se pagou adiantado, o valor vira crédito.`}</p>
        <Field label="Valor" error={missing && !amount ? 'Escreva o valor que você recebeu.' : undefined}
          hint={amount ? `Depois disso: ${balanceWords(owed - amount)}.` : undefined}>
          {(p) => <MoneyInput {...p} value={amount} onChange={setAmount} />}
        </Field>
        <MethodChips value={method} onChange={setMethod} />
        <Field label="Dia" error={dayError}>{(p) => <DayInput {...p} max={today()} value={day} onChange={setDay} />}</Field>
        {save.error && <Notice tone="bad">{capital(save.error.message)}</Notice>}
      </form>
    </Dialog>
  )
}
