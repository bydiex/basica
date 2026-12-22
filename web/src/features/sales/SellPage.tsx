import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate, useSearchParams } from 'react-router'
import { addDays, today } from '@shared/dates'
import { formatMoney } from '@shared/money'
import type { directSaleInput, In } from '@shared/schemas'
import type { PaymentMethod, Sale } from '@shared/types'
import { ApiFailure, queryClient, useSave } from '@/api/client'
import { onlyPicked, PRODUCTS, usePicked } from '@/features/products/data'
import { Failure, useLeaveGuard } from '@/features/products/forms'
import { ProductPicker, type Picked } from '@/features/products/ProductPicker'
import { Button, Chips, Field, Money, MoneyInput, PageHeader, TextInput, toast } from '@/ui'
import { METHODS, useUndoSale } from './sale'
import './sales.css'

type When = 'hoje' | 'ontem' | 'outro'

export default function SellPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { picked, setPicked, touched } = usePicked(true)
  const [prices, setPrices] = useState<Record<number, number | null>>({})
  const [customerName, setCustomerName] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('pix')
  const [when, setWhen] = useState<When>('hoje')
  const [otherDay, setOtherDay] = useState(() => addDays(today(), -2))
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const page = useRef<HTMLDivElement>(null)
  const sell = useSave<Sale, In<typeof directSaleInput>>('POST', '/direct-sales')
  const { undo } = useUndoSale()
  const guard = useLeaveGuard(touched || Boolean(customerName.trim() || note.trim()))

  const back = params.get('produto') ? `/produtos/${params.get('produto')}` : '/vendas'
  const priceOf = ({ product }: Picked): number | null => {
    const typed = prices[product.id]
    return typed === undefined ? product.priceCents : typed
  }
  const total = picked.reduce((sum, p) => sum + p.qty * (priceOf(p) ?? 0), 0)
  const soldOn = when === 'hoje' ? today() : when === 'ontem' ? addDays(today(), -1) : otherDay
  const dayError = !soldOn ? 'Escolha o dia da venda.' : soldOn > today() ? 'Este dia ainda não chegou. Escolha hoje ou antes.' : undefined

  const submit = () => {
    if (dayError || picked.some((p) => priceOf(p) === null)) {
      flushSync(() => setTried(true))
      page.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    sell.mutate({
      soldOn, customerName, method, note,
      items: picked.map((p) => ({ productId: p.product.id, qty: p.qty, priceCents: priceOf(p) ?? undefined })),
    }, {
      onSuccess: (sale) => {
        guard.release()
        toast(`Venda guardada: ${formatMoney(sale.totalCents)}.`, { action: { label: 'Desfazer', run: () => void undo(sale.refId) } })
        navigate(back, { replace: true })
      },
      // Alguém mexeu no estoque enquanto a tela estava aberta: mostra o número certo ao lado de cada produto.
      onError: (e) => { if (e instanceof ApiFailure && e.status === 409) void queryClient.invalidateQueries({ queryKey: [PRODUCTS] }) },
    })
  }

  return (
    <div className="page" ref={page}>
      <PageHeader title="Vendi um produto" back={back}>Para as vendas que você fez, sem comissão para ninguém. Toque em cada produto que vendeu.</PageHeader>
      <div className="sale-sell">
        <ProductPicker picked={picked} onChange={(next) => { setPicked(next); setPrices(onlyPicked(prices, next)) }} limitToStock
          renderExtra={(p) => (
            <>
              <div className="sale-price">
                <Field label="Preço de cada um" error={tried && priceOf(p) === null ? 'Escreva o preço.' : undefined}>
                  {(field) => <MoneyInput {...field} value={priceOf(p)} onChange={(v) => setPrices((all) => ({ ...all, [p.product.id]: v }))} />}
                </Field>
              </div>
              {p.qty > 1 && <span className="sale-line-total num"><span className="sr">Total: </span>{formatMoney(p.qty * (priceOf(p) ?? 0))}</span>}
            </>
          )} />

        <div className="sale-facts">
          <Field label="Quem comprou" optional>{(p) => <TextInput {...p} value={customerName} maxLength={120} autoComplete="off" autoCapitalize="words" onChange={(e) => setCustomerName(e.target.value)} />}</Field>
          <div className="field"><span className="field-label" aria-hidden>Como você recebeu</span><Chips label="Como você recebeu" value={method} onChange={setMethod} options={METHODS} /></div>
          <div className="field">
            <span className="field-label" aria-hidden>Quando foi</span>
            <Chips label="Quando foi" value={when} onChange={setWhen} options={[{ value: 'hoje', label: 'Hoje' }, { value: 'ontem', label: 'Ontem' }, { value: 'outro', label: 'Outro dia' }]} />
          </div>
          {when === 'outro' && <Field label="Dia da venda" error={dayError}>{(p) => <TextInput {...p} type="date" value={otherDay} max={today()} onChange={(e) => setOtherDay(e.target.value)} />}</Field>}
          <Field label="Anotação" optional>{(p) => <TextInput {...p} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />}</Field>
        </div>
      </div>
      <Failure message={sell.error?.message ?? null} />
      {picked.length > 0 && (
        <div className="actionbar">
          <p className="stack"><span className="small muted">Total</span><span className="sale-total"><Money cents={total} animate /></span></p>
          <Button size="lg" busy={sell.isPending} onClick={submit}>Salvar venda</Button>
        </div>
      )}
      {guard.dialog}
    </div>
  )
}
