import { ArrowLeft } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { formatMoney } from '@shared/money'
import type { HoldingLine, SettlementDetail } from '@shared/types'
import { useApi } from '@/api/client'
import { Button, Notice } from '@/ui'
import { dayWords, firstName, methodLabels, nextDue, products, settlementMessage } from './lib'
import { Pending, useTitle, useUndo } from './parts'
import { Done, ReceiptActions, ReceiptMore, Slip, useJustSaved } from './Receipt'

export default function SettlementReceiptPage() {
  const { id = '' } = useParams()
  const { data: s, error, refetch } = useApi<SettlementDetail>(`/settlements/${id}`)
  const { data: holding = [] } = useApi<HoldingLine[]>(s ? `/people/${s.person.id}/holding` : null)
  const fresh = useJustSaved()
  const undo = useUndo()
  useTitle(s && `Acerto com ${s.person.name}`)
  if (!s) return <Pending error={error} retry={refetch} back="/pessoas" backLabel="Pessoas" />

  const who = firstName(s.person.name)
  const payments = s.payments.filter((p) => !p.canceled)
  const due = nextDue(holding)
  const saved = s.paidCents > 0 ? `${who} pagou ${formatMoney(s.paidCents)}.` : s.balanceCents > 0 ? `Falta receber ${formatMoney(s.balanceCents)}.` : ''
  return (
    <div className="page pe pe-receipt-page">
      <Link className="back no-print" to={`/pessoas/${s.person.id}`}><ArrowLeft size={20} aria-hidden /> {who}</Link>
      {fresh && !s.canceled && <Done title="Acerto feito!">{saved} Se algo saiu errado, é só desfazer. Nada se perde.</Done>}
      {s.canceled && <Notice>Este acerto foi desfeito e não conta mais. Os produtos voltaram para a lista de {who}.</Notice>}

      <div className="pe-receipt">
        <ReceiptActions person={s.person} message={settlementMessage(s, holding)} canceled={s.canceled} />
        <Slip title={`Acerto com ${s.person.name}`} day={s.settledOn} number={`Acerto ${s.id}`} canceled={s.canceled} dense={s.lines.length > 8}>
          <ul className="pe-slip-lines">
            {s.lines.map((l) => (
              <li key={l.product.id}>
                <span className="grow">
                  <span className="pe-slip-name">{l.product.name}</span>
                  <span className="item-sub">{[l.sold > 0 && `Vendeu ${l.sold}`, l.returned > 0 && `${l.sold > 0 ? 'voltou' : 'Voltou'} ${l.returned}`].filter(Boolean).join(', ')}</span>
                </span>
                {l.sold > 0 && <span className="num">{formatMoney(l.totalCents)}</span>}
              </li>
            ))}
          </ul>
          <dl className="pe-sums">
            <div><dt>Vendido</dt><dd>{formatMoney(s.totalCents)}</dd></div>
            {s.commissionCents > 0 && <div><dt>Comissão de {who}</dt><dd>{formatMoney(s.commissionCents)}</dd></div>}
            <div className="pe-sums-total"><dt>A pagar</dt><dd>{formatMoney(s.netCents)}</dd></div>
            {payments.map((p) => <div key={p.id}><dt>{who} pagou ({methodLabels[p.method]})</dt><dd>{formatMoney(p.amountCents)}</dd></div>)}
          </dl>
          {!s.canceled && <Now s={s} who={who} due={due} />}
          {s.note && <p className="pe-slip-foot">{s.note}</p>}
        </Slip>
        <ReceiptMore person={s.person} undoLabel="Desfazer este acerto"
          onUndo={s.canceled ? undefined : () => undo.ask({ kind: 'settlement', id: s.id, who, sold: s.sold, returned: s.returned, paidCents: s.paidCents })}>
          {!s.canceled && payments.map((p) => (
            <Button key={p.id} variant="quiet" onClick={() => undo.ask({ kind: 'payment', id: p.id, who, amountCents: p.amountCents })}>Desfazer só o pagamento</Button>
          ))}
        </ReceiptMore>
      </div>
      {undo.dialog}
    </div>
  )
}

/** Como a conta está hoje, com o que veio antes e depois deste acerto. */
function Now({ s, who, due }: { s: SettlementDetail; who: string; due: string | null }) {
  return (
    <p className="pe-slip-foot">
      {s.balanceCents > 0 ? <>Falta {who} pagar <strong>{formatMoney(s.balanceCents)}</strong>. </>
        : s.balanceCents < 0 ? <>{who} tem <strong>{formatMoney(-s.balanceCents)}</strong> de crédito. </> : <>Está tudo pago. </>}
      {s.stillHolding > 0
        ? <>{s.stillHolding === 1 ? 'Continua' : 'Continuam'} com {who} <strong>{products(s.stillHolding)}</strong>{due && <>, próximo acerto em <strong>{dayWords(due)}</strong></>}.</>
        : <>{who} não ficou com nenhum produto.</>}
    </p>
  )
}
