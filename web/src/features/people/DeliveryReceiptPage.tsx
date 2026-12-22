import { ArrowLeft } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { formatMoney, formatPercent } from '@shared/money'
import type { DeliveryDetail } from '@shared/types'
import { useApi } from '@/api/client'
import { Notice } from '@/ui'
import { dayWords, deliveryCommission, deliveryMessage, firstName, products } from './lib'
import { Pending, useTitle, useUndo } from './parts'
import { Done, ReceiptActions, ReceiptMore, Slip, useJustSaved } from './Receipt'

export default function DeliveryReceiptPage() {
  const { id = '' } = useParams()
  const { data: d, error, refetch } = useApi<DeliveryDetail>(`/deliveries/${id}`)
  const fresh = useJustSaved()
  const undo = useUndo()
  useTitle(d && `Entrega para ${d.person.name}`)
  if (!d) return <Pending error={error} retry={refetch} back="/pessoas" backLabel="Pessoas" />

  const who = firstName(d.person.name)
  const commission = deliveryCommission(d.items)
  const rates = new Set(d.items.map((i) => i.commissionBp))
  const settled = d.sold + d.returned > 0
  return (
    <div className="page pe pe-receipt-page">
      <Link className="back no-print" to={`/pessoas/${d.person.id}`}><ArrowLeft size={20} aria-hidden /> {who}</Link>
      {fresh && !d.canceled && <Done title={`Pronto! ${products(d.qty)} com ${who}.`}>Se algo saiu errado, é só desfazer. Nada se perde.</Done>}
      {d.canceled && <Notice>Esta entrega foi desfeita. Os produtos voltaram para casa.</Notice>}

      <div className="pe-receipt">
        <ReceiptActions person={d.person} message={deliveryMessage(d)} canceled={d.canceled} />
        <Slip title={`Entrega para ${d.person.name}`} day={d.deliveredOn} number={`Entrega ${d.id}`} canceled={d.canceled} dense={d.items.length > 8}>
          <ul className="pe-slip-lines">
            {d.items.map((i) => (
              <li key={i.id}>
                <span className="grow"><span className="pe-slip-name">{i.product.name}</span><span className="item-sub">{i.qty} × {formatMoney(i.priceCents)}</span></span>
                <span className="num">{formatMoney(i.qty * i.priceCents)}</span>
              </li>
            ))}
          </ul>
          <dl className="pe-sums">
            <div className="pe-sums-total"><dt>{products(d.qty)}</dt><dd>{formatMoney(d.valueCents)}</dd></div>
            {commission > 0 && <div><dt>Comissão de {who} se vender tudo{rates.size === 1 && ` (${formatPercent(d.items[0]!.commissionBp)})`}</dt><dd>{formatMoney(commission)}</dd></div>}
          </dl>
          <p className="pe-slip-foot">{d.dueOn ? <>Acerto combinado para <strong>{dayWords(d.dueOn)}</strong>.</> : 'Dia do acerto a combinar.'}</p>
          {d.note && <p className="pe-slip-foot">{d.note}</p>}
        </Slip>
        <ReceiptMore person={d.person} undoLabel="Desfazer esta entrega"
          onUndo={d.canCancel ? () => undo.ask({ kind: 'delivery', id: d.id, who, qty: d.qty }) : undefined}
          note={settled ? `Desta entrega, ${[d.sold > 0 && `vendeu ${d.sold}`, d.returned > 0 && `voltou ${d.returned}`, d.remaining > 0 && `continua com ${who} ${d.remaining}`].filter(Boolean).join(', ')}. Para desfazer a entrega, desfaça antes o acerto, na página de ${who}.` : undefined} />
      </div>
      {undo.dialog}
    </div>
  )
}
