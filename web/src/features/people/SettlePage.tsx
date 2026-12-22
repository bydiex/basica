import { ArrowRight, CalendarDays, HandCoins, Search } from 'lucide-react'
import { memo, useCallback, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { today } from '@shared/dates'
import { formatMoney, formatPercent } from '@shared/money'
import { settlementTotals, type SettlementTotals } from '@shared/rules'
import type { In, settlementInput } from '@shared/schemas'
import { fold } from '@shared/text'
import type { HoldingLine, PaymentMethod, PersonDetail, SettlementDetail } from '@shared/types'
import { queryClient, useApi, useSave } from '@/api/client'
import { useCurrent } from '@/api/session'
import { Button, Chips, Empty, Field, LinkButton, Money, MoneyInput, PageHeader, SearchInput, Stepper, TextInput, Thumb, toast } from '@/ui'
import { settleDraftKey, useDraft, wasRefused } from './draft'
import { DueDialog } from './DueDialog'
import { balanceWords, dayWords, dueDay, dueError, firstName, pastDayError, products, type DueChoice } from './lib'
import { DayInput, DraftNotice, DuePicker, MethodChips, OutcomeBar, Pending, Steps, StepTitle } from './parts'

interface Count { sold: number; returned: number }
type Counts = Record<number, Count>
type PayMode = 'tudo' | 'parte' | 'depois'
interface Draft {
  counts: Counts
  pay: PayMode
  /** o valor escrito à mão; em "tudo" vale sempre o que a conta der */
  amountCents: number | null
  method: PaymentMethod
  due: DueChoice
  /** null é hoje */
  settledOn: string | null
  note: string
  /** acertos que já existiam quando a contagem começou: se surgiu outro, esta contagem não vale mais */
  after: string
}
interface Line extends Count { held: HoldingLine }

const none: Count = { sold: 0, returned: 0 }
/** O que foi contado, sem nunca passar do que está com a pessoa agora. */
const toLines = (holding: HoldingLine[], counts: Counts): Line[] => holding.map((held) => {
  const { sold, returned } = counts[held.product.id] ?? none
  const s = Math.min(sold, held.qty)
  return { held, sold: s, returned: Math.min(returned, held.qty - s) }
})

export default function SettlePage() {
  const { id = '' } = useParams()
  // Ao gravar, a tela para de reler a pessoa: o que já foi acertado não pode sumir da conta na frente dela.
  const [frozen, setFrozen] = useState(false)
  const { data, error, refetch } = useApi<PersonDetail>(`/people/${id}`, { enabled: !frozen })
  if (!data) return <Pending error={error} retry={refetch} back={`/pessoas/${id}`} backLabel="Voltar" />
  if (data.holding.length === 0) return <NothingToSettle person={data} />
  const after = data.settlements.filter((s) => !s.canceled).map((s) => s.id).join()
  return <Settle key={`${data.id}:${after}`} person={data} after={after} freeze={setFrozen} reload={refetch} />
}

function NothingToSettle({ person }: { person: PersonDetail }) {
  const who = firstName(person.name)
  return (
    <div className="page page-narrow pe">
      <PageHeader title={`Acerto com ${person.name}`} back={`/pessoas/${person.id}`} backLabel={who} />
      <Empty icon={HandCoins} title={`${who} não tem produtos para acertar`}
        action={person.balanceCents > 0 ? <LinkButton to={`/pessoas/${person.id}?pagar=1`}>Registrar pagamento</LinkButton> : <LinkButton to={`/entregar?pessoa=${person.id}`}>Entregar produtos</LinkButton>}>
        {person.balanceCents > 0 ? `Só ${balanceWords(person.balanceCents)} de vendas anteriores.` : 'Quando você entregar produtos, o acerto deles começa aqui.'}
      </Empty>
    </div>
  )
}

function Settle({ person, after, freeze, reload }: { person: PersonDetail; after: string; freeze: (on: boolean) => void; reload: () => void }) {
  const navigate = useNavigate()
  const { settings } = useCurrent()
  const [params, setParams] = useSearchParams()
  const { draft, change, clear, restart, restored } = useDraft<Draft>(settleDraftKey(person.id), () => ({
    counts: {}, pay: 'tudo', amountCents: null, method: 'pix', due: { kind: 'days', days: settings.defaultDueDays }, settledOn: null, note: '', after,
  }), (saved) => saved.after === after)
  const [nudged, setNudged] = useState(false)
  const [moving, setMoving] = useState(false)
  const save = useSave<SettlementDetail, In<typeof settlementInput>>('POST', '/settlements')

  const who = firstName(person.name)
  const lines = toLines(person.holding, draft.counts)
  const totals = settlementTotals(lines.map((l) => ({ items: l.held.items, sold: l.sold, returned: l.returned })))
  const held = lines.reduce((n, l) => n + l.held.qty, 0)
  const rest = held - totals.sold - totals.returned
  const marked = totals.sold + totals.returned > 0
  const receiving = marked && params.get('passo') === 'receber'

  const go = (step: 'contar' | 'receber') => {
    save.reset()
    setParams(step === 'receber' ? { passo: 'receber' } : {})
  }

  const owed = totals.netCents + person.balanceCents
  const paid = owed <= 0 || draft.pay === 'depois' ? 0 : draft.pay === 'tudo' ? owed : draft.amountCents
  const settledOn = draft.settledOn ?? today()
  const base = settledOn || today()
  const newest = lines.reduce((max, l) => (l.sold + l.returned > 0 && l.held.since > max ? l.held.since : max), '')
  const dayError = pastDayError(settledOn) ?? (settledOn < newest ? `Tem produto entregue em ${dayWords(newest)}. Escolha este dia ou um depois.` : undefined)
  const problem = !paid && owed > 0 && draft.pay !== 'depois' ? `Escreva quanto ${who} pagou ou escolha “Vai pagar depois”.`
    : dayError ?? (rest > 0 ? dueError(draft.due, base) : undefined)

  const finish = async () => {
    if (problem) return
    freeze(true)
    try {
      const done = await save.mutateAsync({
        personId: person.id, settledOn, note: draft.note,
        lines: lines.filter((l) => l.sold + l.returned > 0).map((l) => ({ productId: l.held.product.id, sold: l.sold, returned: l.returned })),
        payment: paid ? { amountCents: paid, method: draft.method } : null,
        nextDueOn: rest > 0 ? dueDay(draft.due, base) : null,
      })
      clear()
      queryClient.setQueryData([`/settlements/${done.id}`], done)
      navigate(`/acertos/${done.id}`, { replace: true, state: { fresh: true } })
    } catch (e) { if (wasRefused(e)) { freeze(false); reload() } }
  }

  return (
    <div className="page pe pe-flow pe-settle">
      <PageHeader title={`Acerto com ${person.name}`} back={`/pessoas/${person.id}`} backLabel={who} />
      <Steps current={receiving ? 'receber' : 'contar'} onGo={go} steps={[
        { key: 'contar', label: 'Contar', ready: true }, { key: 'receber', label: 'Receber', ready: marked },
      ]} />
      {restored && <DraftNotice onRestart={() => { restart(); go('contar') }} />}

      {receiving
        ? (
          <div className="stack gap-4 pe-receive">
            <StepTitle>Quanto {who} pagou agora?</StepTitle>
            <Bill person={person} who={who} lines={lines} totals={totals} owed={owed} />
            {owed > 0
              ? <Paying who={who} owed={owed} draft={draft} change={change} />
              : <p>{owed < 0 ? `${who} não paga nada agora e ainda fica com ${formatMoney(-owed)} de crédito.` : `${who} não precisa pagar nada agora.`}</p>}
            {rest > 0 && (
              <div className="stack gap-1">
                <p><strong className="pe-ink-out">{products(rest)}</strong> {rest === 1 ? 'continua' : 'continuam'} com {who}.</p>
                <DuePicker label="Quando vai ser o próximo acerto?" noneLabel="Deixar como estava" base={base} value={draft.due} onChange={(due) => change(() => ({ due }))} />
              </div>
            )}
            <Field label="Dia deste acerto" error={dayError}>
              {(p) => <DayInput {...p} max={today()} value={settledOn} onChange={(day) => change(() => ({ settledOn: day }))} />}
            </Field>
            <Field label="Anotação" optional>
              {(p) => <TextInput {...p} maxLength={500} autoComplete="off" value={draft.note} onChange={(e) => change(() => ({ note: e.target.value }))} />}
            </Field>
            <p className="muted">Se errar alguma coisa, dá para desfazer o acerto depois.</p>
          </div>
        )
        : <Counting who={who} lines={lines} marked={marked} change={change} counts={draft.counts} onOnlyDate={() => setMoving(true)} />}

      <div className="actionbar pe-bar">
        {receiving
          ? (save.error || problem) && <p className="pe-bar-note" role="alert">{problem ?? save.error?.message}</p>
          : nudged && !marked && (
            <div className="pe-bar-note row between gap-2">
              <p role="alert">Marque o que vendeu ou voltou.</p>
              <button type="button" className="pe-textbtn" onClick={() => setMoving(true)}>Só mudar a data</button>
            </div>
          )}
        <Running totals={totals} who={who} paid={receiving ? paid ?? 0 : null} />
        {receiving
          ? <Button size="lg" busy={save.isPending} disabled={Boolean(problem)} onClick={() => void finish()}>Concluir acerto</Button>
          : <Button size="lg" onClick={() => { setNudged(true); if (marked) go('receber') }}>Receber<ArrowRight aria-hidden /></Button>}
      </div>
      <DueDialog key={String(moving)} person={person} open={moving} onClose={() => setMoving(false)}
        onDone={() => { clear(); navigate(`/pessoas/${person.id}`, { replace: true }) }} />
    </div>
  )
}

/* ---- contar ---- */
type Change = (patch: (now: Draft) => Partial<Draft>) => void
const MANY = 8

function Counting({ who, lines, marked, counts, change, onOnlyDate }: { who: string; lines: Line[]; marked: boolean; counts: Counts; change: Change; onOnlyDate: () => void }) {
  const [query, setQuery] = useState('')
  const words = fold(query).split(/\s+/).filter(Boolean)
  const shown = lines.filter((l) => { const text = fold(`${l.held.product.name} ${l.held.product.brand ?? ''}`); return words.every((w) => text.includes(w)) })
  const rest = lines.reduce((n, l) => n + l.held.qty - l.sold - l.returned, 0)

  const count = useCallback((productId: number, next: Count) => change((d) => ({ counts: { ...d.counts, [productId]: next } })), [change])
  // Só o que ainda não foi marcado muda, para não apagar o que ela já contou.
  const all = (kind: keyof Count, text: string) => {
    change(() => ({ counts: Object.fromEntries(lines.map((l) => {
      const left = l.held.qty - l.sold - l.returned
      return [l.held.product.id, { sold: l.sold, returned: l.returned, [kind]: l[kind] + left }]
    })) }))
    toast(text, { action: { label: 'Desfazer', run: () => change(() => ({ counts })) } })
  }

  return (
    <div className="stack gap-3">
      <div className="stack gap-2">
        <StepTitle>O que {who} vendeu e o que voltou?</StepTitle>
        <p className="muted">Conte junto com {who}. O que você não marcar continua com {who}.</p>
        <div className="row wrap gap-1 pe-bulk">
          <Button variant="secondary" disabled={rest === 0} onClick={() => all('sold', marked ? 'O resto ficou como vendido.' : 'Tudo ficou como vendido.')}>{marked ? 'O resto vendeu' : 'Vendeu tudo'}</Button>
          <Button variant="secondary" disabled={rest === 0} onClick={() => all('returned', marked ? 'O resto ficou como devolvido.' : 'Tudo ficou como devolvido.')}>{marked ? 'O resto voltou' : 'Voltou tudo'}</Button>
          {marked
            ? <Button variant="quiet" onClick={() => { change(() => ({ counts: {} })); toast('Contagem zerada.', { action: { label: 'Desfazer', run: () => change(() => ({ counts })) } }) }}>Zerar</Button>
            : <Button variant="quiet" onClick={onOnlyDate}><CalendarDays aria-hidden />Só mudar a data</Button>}
        </div>
      </div>
      {lines.length > MANY && <SearchInput label="Buscar produto" value={query} onChange={setQuery} autoComplete="off" />}
      {shown.length === 0 && <p className="row gap-1 muted" role="status"><Search size={20} aria-hidden />{who} não tem nenhum produto com “{query.trim()}”.</p>}
      <ul className="list" aria-label={`Produtos com ${who}`}>
        {shown.map((l) => <CountRow key={l.held.product.id} held={l.held} sold={l.sold} returned={l.returned} who={who} onCount={count} />)}
      </ul>
    </div>
  )
}

const CountRow = memo(function CountRow({ held, sold, returned, who, onCount }: { held: HoldingLine; sold: number; returned: number; who: string; onCount: (productId: number, next: Count) => void }) {
  const { product, qty, items } = held
  const rest = qty - sold - returned
  const prices = items.map((i) => i.priceCents)
  const [low, high] = [Math.min(...prices), Math.max(...prices)]
  const { totalCents } = settlementTotals([{ items, sold, returned }])
  // Quando não sobra nada, aumentar um lado tira do outro: "vendeu tudo, ah não, voltou 1".
  const sell = (n: number) => onCount(product.id, { sold: n, returned: Math.min(returned, qty - n) })
  const giveBack = (n: number) => onCount(product.id, { sold: Math.min(sold, qty - n), returned: n })
  return (
    <li className="pe-count">
      <div className="pe-count-what">
        <Thumb url={product.photoUrl} name={product.name} size={56} />
        <div className="grow stack">
          <span className="item-title pe-wrap">{product.name}</span>
          <span className="item-sub">{product.brand && `${product.brand} · `}{low === high ? formatMoney(low) : `de ${formatMoney(low)} a ${formatMoney(high)}`}</span>
          <span className="pe-took">Levou {qty}</span>
        </div>
      </div>
      <Side label="Vendeu" fill="pe-fill-sold" value={sold} max={qty} onChange={sell} spoken={`vendidos de ${product.name}`} all="Vendeu tudo" allSpoken={`Vendeu tudo de ${product.name}`} />
      <Side label="Voltou" fill="pe-fill-home" value={returned} max={qty} onChange={giveBack} spoken={`devolvidos de ${product.name}`} all="Voltou tudo" allSpoken={`Voltou tudo de ${product.name}`} />
      <div className="pe-count-result">
        <OutcomeBar sold={sold} returned={returned} rest={rest} />
        <div className="row between gap-2 wrap">
          <span className="pe-key"><i className="pe-dot pe-fill-out" aria-hidden />Continua com {who}: <strong className="num">{rest}</strong></span>
          {sold > 0 && <span className="pe-ink-sold num">{formatMoney(totalCents)} vendido</span>}
        </div>
      </div>
    </li>
  )
})

function Side({ label, fill, value, max, onChange, spoken, all, allSpoken }: { label: string; fill: string; value: number; max: number; onChange: (n: number) => void; spoken: string; all: string; allSpoken: string }) {
  return (
    <div className="pe-side">
      <span className="pe-key" aria-hidden><i className={`pe-dot ${fill}`} />{label}</span>
      <Stepper value={value} onChange={onChange} max={max} label={spoken} />
      <button type="button" className="pe-all" aria-pressed={value === max} aria-label={allSpoken} onClick={() => onChange(max)}>{all}</button>
    </div>
  )
}

/* ---- receber ---- */
function Bill({ person, who, lines, totals, owed }: { person: PersonDetail; who: string; lines: Line[]; totals: SettlementTotals; owed: number }) {
  const rates = new Set(lines.filter((l) => l.sold > 0).flatMap((l) => l.held.items.map((i) => i.commissionBp)))
  const [rate] = rates
  const before = person.balanceCents
  return (
    <dl className="pe-sums">
      <div><dt>{totals.sold > 0 ? `Vendeu ${products(totals.sold)}` : 'Nada vendido desta vez'}</dt><dd>{formatMoney(totals.totalCents)}</dd></div>
      {totals.commissionCents > 0 && <div><dt>Comissão de {who}{rates.size === 1 && rate !== undefined && ` (${formatPercent(rate)})`}</dt><dd>menos {formatMoney(totals.commissionCents)}</dd></div>}
      {before !== 0 && <div className="pe-sums-part"><dt>Deste acerto</dt><dd>{formatMoney(totals.netCents)}</dd></div>}
      {before > 0 && <div><dt>{who} já devia antes</dt><dd>mais {formatMoney(before)}</dd></div>}
      {before < 0 && <div><dt>Crédito que {who} já tinha</dt><dd>menos {formatMoney(-before)}</dd></div>}
      <div className="pe-sums-total"><dt>{who} paga para você</dt><dd>{formatMoney(Math.max(0, owed))}</dd></div>
    </dl>
  )
}

function Paying({ who, owed, draft, change }: { who: string; owed: number; draft: Draft; change: Change }) {
  const box = useRef<HTMLDivElement>(null)
  const amount = draft.pay === 'tudo' ? owed : draft.pay === 'depois' ? 0 : draft.amountCents
  const mode: PayMode = draft.pay === 'parte' && amount !== null && amount >= owed ? 'tudo' : draft.pay
  const left = owed - (amount ?? 0)
  const choose = (pay: PayMode) => {
    change(() => ({ pay, amountCents: null }))
    if (pay === 'parte') requestAnimationFrame(() => box.current?.querySelector('input')?.focus())
  }
  return (
    <div className="stack gap-3" ref={box}>
      <Chips label={`Quanto ${who} pagou`} value={mode} onChange={choose} options={[
        { value: 'tudo', label: 'Pagou tudo' }, { value: 'parte', label: 'Pagou uma parte' }, { value: 'depois', label: 'Vai pagar depois' },
      ]} />
      {mode !== 'depois' && (
        <>
          <Field label="Valor que você recebeu" hint={
            amount === null ? `O total é ${formatMoney(owed)}.`
              : left > 0 ? `Fica faltando ${formatMoney(left)}.`
                : left < 0 ? `${who} pagou ${formatMoney(-left)} a mais, que vira crédito.` : `Com isso, ${who} não fica devendo nada.`
          }>
            {(p) => <div className="pe-amount"><MoneyInput {...p} value={amount} onChange={(cents) => change(() => ({ pay: 'parte', amountCents: cents }))} /></div>}
          </Field>
          <MethodChips value={draft.method} onChange={(method) => change(() => ({ method }))} />
        </>
      )}
      {mode === 'depois' && <p>Fica faltando <strong className="num">{formatMoney(owed)}</strong>. O aplicativo lembra você na página de {who}.</p>}
    </div>
  )
}

/* ---- rodapé ---- */
function Running({ totals, who, paid }: { totals: SettlementTotals; who: string; paid: number | null }) {
  return (
    <div className="pe-running">
      <dl aria-hidden>
        <div><dt>Vendido</dt><dd><Money cents={totals.totalCents} animate /></dd></div>
        <div><dt>Comissão<span className="pe-wide"> de {who}</span></dt><dd><Money cents={totals.commissionCents} animate /></dd></div>
        <div className="pe-running-main">
          <dt>{paid === null ? `${who} paga para você` : 'Recebendo agora'}</dt>
          <dd><Money cents={paid ?? totals.netCents} animate /></dd>
        </div>
      </dl>
      <p className="sr" role="status">
        Vendido {formatMoney(totals.totalCents)}. Comissão de {who} {formatMoney(totals.commissionCents)}. {paid === null ? `${who} paga para você ${formatMoney(totals.netCents)}` : `Recebendo agora ${formatMoney(paid)}`}.
      </p>
    </div>
  )
}
