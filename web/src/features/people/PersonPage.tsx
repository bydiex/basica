import { ArchiveRestore, Banknote, HandCoins, MessageCircle, PackageOpen, PackagePlus, Pencil } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { today } from '@shared/dates'
import { formatMoney, formatPercent, plural } from '@shared/money'
import type { HoldingLine, Person, PersonDetail } from '@shared/types'
import { useApi, useSave } from '@/api/client'
import { Avatar, Badge, Button, LinkButton, Notice, PageHeader, Section, Stat, Thumb, toast, toastError } from '@/ui'
import { settleLabel } from './draft'
import { DueDialog } from './DueDialog'
import { ago, balanceWords, buildHistory, dayWords, dueWords, firstName, hasPhone, maskPhone, methodLabels, products, reminderMessage, type HistoryEvent } from './lib'
import { capital, Pending, useTitle, useUndo, WhatsAppButton, type UndoTarget } from './parts'
import { PaymentDialog } from './PaymentDialog'

export default function PersonPage() {
  const { id = '' } = useParams()
  const { data, error, refetch } = useApi<PersonDetail>(`/people/${id}`)
  useTitle(data?.name)
  if (!data) return <Pending error={error} retry={refetch} back="/pessoas" backLabel="Pessoas" />
  return <Portrait key={data.id} person={data} />
}

function Portrait({ person: p }: { person: PersonDetail }) {
  const [params, setParams] = useSearchParams()
  const who = firstName(p.name)
  const holds = p.itemsOut > 0
  const [moving, setMoving] = useState(false)
  const paying = params.get('pagar') === '1' && !p.archived
  const setPaying = (open: boolean) => setParams(open ? { pagar: '1' } : {}, { replace: true, preventScrollReset: true })
  const about = [p.phone && maskPhone(p.phone), p.city, p.commissionBp > 0 ? `comissão de ${formatPercent(p.commissionBp)}` : 'sem comissão'].filter(Boolean).join(' · ')

  return (
    <div className="page pe">
      <PageHeader back="/pessoas" backLabel="Pessoas"
        title={<span className="pe-name"><Avatar id={p.id} name={p.name} size={56} /><span>{p.name}</span></span>}
        actions={<LinkButton variant="quiet" to={`/pessoas/${p.id}/editar`}><Pencil aria-hidden />Mudar dados</LinkButton>}>
        {capital(about)}
      </PageHeader>

      {p.archived && <ArchivedNotice person={p} />}
      {p.note && <p className="pe-note">{p.note}</p>}

      <div className="stack gap-3">
        <div className="stats pe-stats">
          <Stat label={`Com ${who} agora`} value={holds ? products(p.itemsOut) : 'Nada'} sub={holds ? `${formatMoney(p.valueOutCents)} no preço de venda` : undefined} />
          <Stat label={p.balanceCents < 0 ? `Crédito de ${who}` : 'Falta receber'} value={formatMoney(Math.abs(p.balanceCents))}
            sub={p.balanceCents === 0 ? 'Tudo pago' : p.balanceCents < 0 ? 'Desconta do próximo acerto' : 'De produtos já vendidos'} />
          {holds && (
            <Stat label="Próximo acerto" value={p.nextDueOn ? dayWords(p.nextDueOn) : 'Sem dia'} sub={
              <span className="pe-due">
                {p.nextDueOn && <span className={p.overdue ? 'pe-late' : undefined}>{capital(dueWords(p.nextDueOn))}</span>}
                <button type="button" className="pe-textbtn" onClick={() => setMoving(true)}>{p.nextDueOn ? 'Mudar data' : 'Marcar data'}</button>
              </span>
            } />
          )}
        </div>
        {!p.archived && (
          <div className="pe-actions">
            {holds
              ? <LinkButton size="lg" to={`/pessoas/${p.id}/acerto`}><HandCoins aria-hidden />{settleLabel(p.id)}</LinkButton>
              : <LinkButton size="lg" to={`/entregar?pessoa=${p.id}`}><PackagePlus aria-hidden />Entregar produtos</LinkButton>}
            {holds && <LinkButton size="lg" variant="secondary" to={`/entregar?pessoa=${p.id}`}><PackagePlus aria-hidden />Entregar mais</LinkButton>}
            <Button size="lg" variant="secondary" onClick={() => setPaying(true)}><Banknote aria-hidden />Registrar pagamento</Button>
            {hasPhone(p.phone)
              ? <WhatsAppButton size="lg" variant="secondary" phone={p.phone} text={reminderMessage(p)}>WhatsApp</WhatsAppButton>
              : <LinkButton size="lg" variant="secondary" to={`/pessoas/${p.id}/editar`}><MessageCircle aria-hidden />Pôr o WhatsApp</LinkButton>}
          </div>
        )}
      </div>

      <Section title={`O que está com ${who}`}>
        {holds
          ? <ul className="list" aria-label={`Produtos com ${who}`}>{p.holding.map((h) => <Held key={h.product.id} line={h} />)}</ul>
          : <p className="muted">{who} não tem nenhum produto seu agora. Quando você entregar, cada um aparece aqui com a quantidade e o dia.</p>}
      </Section>

      <History person={p} who={who} />
      <DueDialog key={`dia-${moving}`} person={p} open={moving} onClose={() => setMoving(false)} />
      <PaymentDialog key={String(paying)} person={p} open={paying} onClose={() => setPaying(false)} />
    </div>
  )
}

function Held({ line: h }: { line: HoldingLine }) {
  return (
    <li className="pe-line">
      <Thumb url={h.product.photoUrl} name={h.product.name} size={60} />
      <span className="grow stack">
        <span className="item-title pe-wrap">{h.product.name}</span>
        <span className="item-sub">Desde {dayWords(h.since)}, {ago(h.since)}</span>
      </span>
      <span className="item-end stack"><strong className="pe-ink-out">{plural(h.qty, 'unidade', 'unidades')}</strong><span className="item-sub num">{formatMoney(h.valueCents)}</span></span>
    </li>
  )
}

function ArchivedNotice({ person }: { person: Person }) {
  const restore = useSave<Person>('POST', `/people/${person.id}/restore`)
  return (
    <Notice tone="warn">
      <div className="row wrap between gap-2">
        <span>{person.name} está nos arquivados e não aparece nas listas.</span>
        <Button variant="secondary" busy={restore.isPending} onClick={() => void restore.mutateAsync().then(() => toast(`${person.name} voltou para a lista.`), toastError)}><ArchiveRestore aria-hidden />Trazer de volta</Button>
      </div>
    </Notice>
  )
}

/* ---- história ---- */
const FIRST = 8

function History({ person: p, who }: { person: PersonDetail; who: string }) {
  const [all, setAll] = useState(false)
  const undo = useUndo()
  const events = buildHistory(p)
  const shown = all ? events : events.slice(0, FIRST)
  return (
    <Section title="História">
      {p.soldTotal > 0 && (
        <p className="pe-sofar">
          {who} já vendeu <strong className="pe-ink-sold">{products(p.soldTotal)}</strong>, {formatMoney(p.revenueCents)} no total. Você ficou com {formatMoney(p.revenueCents - p.commissionCents)}{p.commissionCents > 0 && ` e ${who} com ${formatMoney(p.commissionCents)} de comissão`}.
        </p>
      )}
      {events.length === 0
        ? <p className="muted">As entregas, os acertos e os pagamentos vão aparecer aqui, do mais novo para o mais antigo.</p>
        : <ol className="pe-history">{shown.map((e) => <HistoryRow key={`${e.kind}-${e.id}`} event={e} who={who} onUndo={undo.ask} />)}</ol>}
      {events.length > shown.length && <div><Button variant="secondary" onClick={() => setAll(true)}>Ver tudo ({events.length})</Button></div>}
      {undo.dialog}
    </Section>
  )
}

const icons = { delivery: PackageOpen, settlement: HandCoins, payment: Banknote }

function HistoryRow({ event: e, who, onUndo }: { event: HistoryEvent; who: string; onUndo: (t: UndoTarget) => void }) {
  const Icon = icons[e.kind]
  const { title, sub, to, undo } = describe(e, who)
  return (
    <li className="pe-event" data-kind={e.kind} data-canceled={e.data.canceled || undefined}>
      <span className="pe-event-icon" aria-hidden><Icon size={20} /></span>
      <div className="grow stack">
        <span className="item-title">{to ? <Link className="pe-plain" to={to}>{title}</Link> : title}</span>
        <span className="item-sub">{sub}</span>
        <span className="item-sub">{dayWords(e.day)}{e.day <= today() && e.day.slice(0, 4) === today().slice(0, 4) && `, ${ago(e.day)}`}</span>
      </div>
      {e.data.canceled ? <Badge>Desfeito</Badge> : undo && <button type="button" className="pe-textbtn pe-undo" aria-label={`Desfazer: ${title}, ${dayWords(e.day)}`} onClick={() => onUndo(undo)}>Desfazer</button>}
    </li>
  )
}

function describe(e: HistoryEvent, who: string): { title: string; sub: string; to?: string; undo?: UndoTarget } {
  if (e.kind === 'delivery') {
    const d = e.data
    return {
      title: `Entrega de ${products(d.qty)}`, to: `/entregas/${d.id}`,
      sub: `${formatMoney(d.valueCents)} no preço de venda${!d.canceled && d.remaining > 0 && d.remaining < d.qty ? `. Ainda com ${who}: ${d.remaining}` : ''}`,
      undo: d.sold + d.returned === 0 ? { kind: 'delivery', id: d.id, who, qty: d.qty } : undefined,
    }
  }
  if (e.kind === 'settlement') {
    const s = e.data
    const moved = [s.sold > 0 && `vendeu ${s.sold}`, s.returned > 0 && `voltou ${s.returned}`].filter(Boolean).join(', ')
    return {
      title: `Acerto: ${moved}`, to: `/acertos/${s.id}`,
      sub: s.sold > 0 ? `Vendido ${formatMoney(s.totalCents)}, sua parte ${formatMoney(s.netCents)}. ${s.canceled ? '' : s.paidCents > 0 ? `Pagou ${formatMoney(s.paidCents)}.` : 'Não pagou no dia.'}`.trim() : s.paidCents > 0 ? `Pagou ${formatMoney(s.paidCents)}.` : 'Nada vendido desta vez.',
      undo: { kind: 'settlement', id: s.id, who, sold: s.sold, returned: s.returned, paidCents: s.paidCents },
    }
  }
  const x = e.data
  return {
    title: `Pagou ${formatMoney(x.amountCents)}`, sub: [methodLabels[x.method], x.note].filter(Boolean).join('. '),
    undo: { kind: 'payment', id: x.id, who, amountCents: x.amountCents },
  }
}
