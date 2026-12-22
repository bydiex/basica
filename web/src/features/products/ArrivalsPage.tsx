import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { formatMoney, plural } from '@shared/money'
import type { In, stockEntryInput } from '@shared/schemas'
import { useSave } from '@/api/client'
import { Button, Field, MoneyInput, PageHeader, toast } from '@/ui'
import { onlyPicked, usePicked } from './data'
import { Failure, useLeaveGuard } from './forms'
import { ProductPicker } from './ProductPicker'
import './products.css'

export default function ArrivalsPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { picked, setPicked, touched } = usePicked(false)
  const [costs, setCosts] = useState<Record<number, number | null>>({})
  const save = useSave<{ ok: true }, In<typeof stockEntryInput>>('POST', '/stock-entries')
  const guard = useLeaveGuard(touched)
  const back = params.get('produto') ? `/produtos/${params.get('produto')}` : '/produtos'
  const units = picked.reduce((n, p) => n + p.qty, 0)

  const submit = () => save.mutate({ items: picked.map((p) => ({ productId: p.product.id, qty: p.qty, costCents: costs[p.product.id] ?? undefined })) }, {
    onSuccess: () => {
      guard.release()
      toast(`Pronto! ${plural(units, 'produto', 'produtos')} a mais em casa.`)
      navigate(back, { replace: true })
    },
  })

  return (
    <div className="page page-narrow">
      <PageHeader title="Chegou produto" back={back}>Toque em cada produto que chegou. Toque de novo para somar mais um.</PageHeader>
      <ProductPicker picked={picked} onChange={(next) => { setPicked(next); setCosts(onlyPicked(costs, next)) }} limitToStock={false}
        renderExtra={({ product }) => (
          <div className="prod-cost">
            <Field label="Custou cada um" optional>
              {(p) => <MoneyInput {...p} value={costs[product.id] ?? null} placeholder={product.costCents ? formatMoney(product.costCents).replace(/[^\d.,]/g, '') : '0,00'} onChange={(v) => setCosts((c) => ({ ...c, [product.id]: v }))} />}
            </Field>
          </div>
        )} />
      <Failure message={save.error?.message ?? null} />
      {picked.length > 0 && (
        <div className="actionbar">
          <p className="prod-bar-note">{plural(picked.length, 'tipo de produto', 'tipos de produto')}</p>
          <Button size="lg" busy={save.isPending} onClick={submit}>Guardar {plural(units, 'produto', 'produtos')}</Button>
        </div>
      )}
      {guard.dialog}
    </div>
  )
}
