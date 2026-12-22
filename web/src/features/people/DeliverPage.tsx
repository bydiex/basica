import { Check, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { today } from '@shared/dates'
import { formatMoney, formatPercent, plural } from '@shared/money'
import type { deliveryInput, In } from '@shared/schemas'
import type { DeliveryDetail, PersonListItem, Product } from '@shared/types'
import { queryClient, useApi, useSave } from '@/api/client'
import { useCurrent } from '@/api/session'
import { ProductPicker, type Picked } from '@/features/products/ProductPicker'
import { Avatar, Button, Field, Item, LoadError, LoadingList, MoneyInput, Notice, PageHeader, SearchInput, TextInput, Thumb } from '@/ui'
import { useDraft, wasRefused } from './draft'
import { deliveryCommission, dueDay, dueError, firstName, pastDayError, products as countProducts, searchPeople, type DueChoice } from './lib'
import { DayInput, DraftNotice, DuePicker, Steps, StepTitle } from './parts'
import { PersonForm } from './PersonForm'

type Step = 'quem' | 'produtos' | 'conferir'
interface Draft {
  personId: number | null
  /** null enquanto nada foi escolhido: vale o produto que veio no endereço */
  picked: Picked[] | null
  /** só os preços mudados aqui; null é campo vazio */
  prices: Record<number, number | null>
  /** null é hoje */
  deliveredOn: string | null
  due: DueChoice
  note: string
}

export default function DeliverPage() {
  const [params] = useSearchParams()
  const person = params.get('pessoa') ?? ''
  const product = params.get('produto') ?? ''
  return <Deliver key={`${person}:${product}`} fromPerson={Number(person) || null} fromProduct={Number(product) || null} />
}

function Deliver({ fromPerson, fromProduct }: { fromPerson: number | null; fromProduct: number | null }) {
  const navigate = useNavigate()
  const { settings } = useCurrent()
  const [params, setParams] = useSearchParams()
  // Ao gravar, a tela para de reler as listas: o que já saiu de casa não pode mudar o que está sendo mostrado.
  const [frozen, setFrozen] = useState(false)
  const people = useApi<PersonListItem[]>('/people?status=active', { enabled: !frozen })
  const stock = useApi<Product[]>('/products?status=active', { enabled: !frozen })
  const { draft, change, clear, restart, restored } = useDraft<Draft>(`entrega.${fromPerson ?? ''}.${fromProduct ?? ''}`, () => ({
    personId: fromPerson, picked: null, prices: {}, deliveredOn: null, due: { kind: 'days', days: settings.defaultDueDays }, note: '',
  }))
  const save = useSave<DeliveryDetail, In<typeof deliveryInput>>('POST', '/deliveries')

  const person = people.data?.find((p) => p.id === draft.personId)
  const first = stock.data?.find((p) => p.id === fromProduct && p.stock > 0)
  const picked = draft.picked ?? (first ? [{ product: first, qty: 1 }] : [])
  const lines = picked.map(({ product, qty }) => {
    const fresh = stock.data?.find((p) => p.id === product.id) ?? product
    const typed = draft.prices[product.id]
    return { product: fresh, qty, priceCents: typed === undefined ? fresh.priceCents : typed }
  })
  const qty = lines.reduce((n, l) => n + l.qty, 0)
  const totalCents = lines.reduce((n, l) => n + l.qty * (l.priceCents ?? 0), 0)
  const tooMany = lines.some((l) => l.qty > l.product.stock)
  const canReview = qty > 0 && !tooMany

  const asked = (params.get('passo') as Step | null) ?? (fromPerson ? 'produtos' : 'quem')
  const step: Step = people.data && !person ? 'quem' : asked === 'conferir' && canReview ? 'conferir' : asked === 'quem' ? 'quem' : 'produtos'
  const go = (next: Step) => setParams((now) => { const p = new URLSearchParams(now); p.set('passo', next); return p })
  const who = person ? firstName(person.name) : ''

  const deliveredOn = draft.deliveredOn ?? today()
  const base = deliveredOn || today()
  const problem = pastDayError(deliveredOn) ?? dueError(draft.due, base) ?? (lines.some((l) => l.priceCents === null) ? 'Falta o preço de um produto.' : undefined)

  const deliver = async () => {
    if (!person || problem) return
    setFrozen(true)
    try {
      const done = await save.mutateAsync({
        personId: person.id, deliveredOn, dueOn: dueDay(draft.due, base), note: draft.note,
        items: lines.map((l) => ({ productId: l.product.id, qty: l.qty, priceCents: l.priceCents ?? undefined })),
      })
      clear()
      queryClient.setQueryData([`/deliveries/${done.id}`], done)
      navigate(`/entregas/${done.id}`, { replace: true, state: { fresh: true } })
    } catch (e) { if (wasRefused(e)) { setFrozen(false); void stock.refetch() } }
  }

  const back = fromPerson ? `/pessoas/${fromPerson}` : fromProduct ? `/produtos/${fromProduct}` : '/pessoas'
  const failed = !people.data ? people : !stock.data ? stock : null

  return (
    <div className="page page-narrow pe pe-flow">
      <PageHeader title="Entregar produtos" back={back} />
      <Steps<Step> current={step} onGo={go} steps={[
        { key: 'quem', label: 'Para quem', ready: true },
        { key: 'produtos', label: 'Produtos', ready: Boolean(person) },
        { key: 'conferir', label: 'Conferir', ready: Boolean(person) && canReview },
      ]} />
      {restored && <DraftNotice onRestart={() => { restart(); go(fromPerson ? 'produtos' : 'quem') }} />}

      {failed ? (failed.error ? <LoadError error={failed.error} retry={failed.refetch} /> : <LoadingList />) : (
        <>
          {person && step !== 'quem' && (
            <div className="pe-for">
              <Avatar id={person.id} name={person.name} size={44} />
              <span className="grow stack"><span className="item-title pe-wrap">Para {person.name}</span><span className="item-sub">{person.itemsOut > 0 ? `Já está com ${countProducts(person.itemsOut)}` : 'Sem produtos agora'}</span></span>
              <button type="button" className="pe-textbtn" onClick={() => go('quem')}>Trocar</button>
            </div>
          )}

          {step === 'quem' && <ChoosePerson people={people.data ?? []} chosen={draft.personId} onChoose={(id) => { change(() => ({ personId: id })); go('produtos') }} />}

          {step === 'produtos' && (
            <div className="stack gap-3">
              <StepTitle>O que você vai deixar com {who}?</StepTitle>
              <ProductPicker limitToStock picked={picked} onChange={(next) => change(() => ({ picked: next }))} />
            </div>
          )}

          {step === 'conferir' && person && (
            <div className="stack gap-4">
              <StepTitle>Está tudo certo?</StepTitle>
              <section className="stack gap-2" aria-label="Produtos desta entrega">
                <ul className="list">
                  {lines.map((l) => (
                    <li className="pe-review" key={l.product.id}>
                      <Thumb url={l.product.photoUrl} name={l.product.name} size={52} />
                      <span className="stack pe-review-name"><span className="item-title pe-wrap">{l.product.name}</span><span className="item-sub">{plural(l.qty, 'unidade', 'unidades')}</span></span>
                      <div className="pe-review-price">
                        <Field label="Preço de cada" error={l.priceCents === null ? 'Escreva o preço.' : undefined}>
                          {(p) => <MoneyInput {...p} aria-label={`Preço de cada ${l.product.name}`} value={l.priceCents} onChange={(cents) => change((d) => ({ prices: { ...d.prices, [l.product.id]: cents } }))} />}
                        </Field>
                      </div>
                      <strong className="num pe-review-total">{formatMoney(l.qty * (l.priceCents ?? 0))}</strong>
                    </li>
                  ))}
                </ul>
                <div><Button variant="secondary" onClick={() => go('produtos')}>Mudar os produtos</Button></div>
              </section>

              <IfAllSells lines={lines} totalCents={totalCents} commissionBp={person.commissionBp} who={who} />

              <DuePicker label="Quando vai ser o acerto?" noneLabel="Sem dia certo" base={base} value={draft.due} onChange={(due) => change(() => ({ due }))} />
              <Field label="Dia da entrega" error={pastDayError(deliveredOn)}>
                {(p) => <DayInput {...p} max={today()} value={deliveredOn} onChange={(day) => change(() => ({ deliveredOn: day }))} />}
              </Field>
              <Field label="Anotação" optional>
                {(p) => <TextInput {...p} maxLength={500} autoComplete="off" value={draft.note} onChange={(e) => change(() => ({ note: e.target.value }))} />}
              </Field>
              <p className="muted">Se errar alguma coisa, dá para desfazer a entrega depois.</p>
            </div>
          )}

          {step !== 'quem' && (
            <div className="actionbar pe-bar">
              {step === 'produtos' && tooMany && <p className="pe-bar-note" role="alert">Tem produto acima do que há em casa. Diminua a quantidade.</p>}
              {step === 'conferir' && (save.error || problem) && <div className="pe-bar-note" role="alert">{problem ?? save.error?.message}</div>}
              <div className="pe-bar-sum">
                <span className="stat-label">{qty > 0 ? countProducts(qty) : 'Nenhum produto ainda'}</span>
                <strong className="num">{formatMoney(totalCents)}</strong>
              </div>
              {step === 'produtos'
                ? <Button size="lg" disabled={!canReview} onClick={() => go('conferir')}>Conferir</Button>
                : <Button size="lg" className="pe-long" busy={save.isPending} disabled={Boolean(problem)} onClick={() => void deliver()}><span>Entregar {countProducts(qty)} para {who}</span></Button>}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function IfAllSells({ lines, totalCents, commissionBp, who }: { lines: { qty: number; priceCents: number | null }[]; totalCents: number; commissionBp: number; who: string }) {
  const commission = deliveryCommission(lines.map((l) => ({ qty: l.qty, priceCents: l.priceCents ?? 0, commissionBp })))
  return (
    <dl className="pe-sums">
      <div className="pe-sums-total"><dt>Total no preço de venda</dt><dd>{formatMoney(totalCents)}</dd></div>
      {commission > 0 && <div><dt>Se vender tudo, {who} fica com {formatPercent(commissionBp)}</dt><dd>{formatMoney(commission)}</dd></div>}
      <div><dt>{commission > 0 ? 'E paga para você' : `Se vender tudo, ${who} paga para você`}</dt><dd>{formatMoney(totalCents - commission)}</dd></div>
    </dl>
  )
}

function ChoosePerson({ people, chosen, onChoose }: { people: PersonListItem[]; chosen: number | null; onChoose: (id: number) => void }) {
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(people.length === 0)
  const typed = query.trim()
  const found = searchPeople(people, query)

  if (creating)
    return (
      <div className="stack gap-3">
        <StepTitle key="nova">Quem vai receber os produtos?</StepTitle>
        <PersonForm short startName={found.length === 0 ? typed : ''} submitLabel="Cadastrar e continuar" onDone={(p) => onChoose(p.id)} onCancel={people.length > 0 ? () => setCreating(false) : undefined} />
      </div>
    )
  return (
    <div className="stack gap-3">
      <StepTitle key="quem">Para quem você vai entregar?</StepTitle>
      {people.length > 6 && <SearchInput label="Buscar pessoa" value={query} onChange={setQuery} autoComplete="off" />}
      <ul className="list" aria-label="Pessoas">
        {found.map((p) => (
          <Item key={p.id} onClick={() => onChoose(p.id)} lead={<Avatar id={p.id} name={p.name} />} title={<span className="pe-wrap">{p.name}</span>}
            sub={p.itemsOut > 0 ? `Já está com ${countProducts(p.itemsOut)}` : 'Sem produtos agora'}
            end={p.id === chosen ? <span className="pe-chosen"><Check size={24} aria-hidden /><span className="sr">Pessoa escolhida</span></span> : undefined} />
        ))}
      </ul>
      {found.length === 0 && <Notice>Ninguém com “{typed}” na sua lista.</Notice>}
      <div><Button variant="secondary" size="lg" onClick={() => setCreating(true)}><UserPlus aria-hidden />{found.length === 0 ? `Cadastrar ${typed}` : 'Cadastrar outra pessoa'}</Button></div>
    </div>
  )
}
