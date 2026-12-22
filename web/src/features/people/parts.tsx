import { ArrowLeft, Check, MessageCircle } from 'lucide-react'
import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router'
import { daysBetween, today } from '@shared/dates'
import { formatMoney } from '@shared/money'
import type { PaymentMethod, PersonListItem } from '@shared/types'
import { useSave } from '@/api/client'
import { useCurrent } from '@/api/session'
import { Badge, Button, Chips, Confirm, LoadError, LoadingList, Notice, TextInput, toast } from '@/ui'
import { dayWords, dueDay, dueError, dueWords, methodLabels, products, whatsAppUrl, type DueChoice } from './lib'
import './people.css'

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function useTitle(title: string | undefined) {
  useEffect(() => { if (title) document.title = `${title} | Básica` }, [title])
}

/** Página que ainda não tem o que mostrar: carregando ou sem conseguir carregar. */
export function Pending({ error, retry, back, backLabel }: { error: Error | null; retry: () => void; back: string; backLabel: string }) {
  return (
    <div className="page page-narrow pe">
      <Link className="back" to={back}><ArrowLeft size={20} aria-hidden /> {backLabel}</Link>
      {error ? <LoadError error={error} retry={retry} /> : <LoadingList />}
    </div>
  )
}

export function Due({ nextDueOn, overdue }: Pick<PersonListItem, 'nextDueOn' | 'overdue'>) {
  const text = capital(dueWords(nextDueOn))
  if (overdue) return <Badge tone="bad">{text}</Badge>
  const soon = nextDueOn !== null && daysBetween(today(), nextDueOn) <= 1
  return soon ? <Badge tone="warn">{text}</Badge> : <span className="item-sub">{text}</span>
}

export function WhatsAppButton({ phone, text, variant, size, block, children }: { phone: string | null; text: string; variant?: 'primary' | 'secondary'; size?: 'lg'; block?: boolean; children: ReactNode }) {
  return (
    <Button variant={variant} size={size} block={block} onClick={() => window.open(whatsAppUrl(phone, text), '_blank', 'noopener')}>
      <MessageCircle aria-hidden />{children}
    </Button>
  )
}

export function MethodChips({ value, onChange }: { value: PaymentMethod; onChange: (m: PaymentMethod) => void }) {
  const options = (Object.keys(methodLabels) as PaymentMethod[]).map((m) => ({ value: m, label: methodLabels[m] }))
  return (
    <div className="field">
      <span className="field-label" aria-hidden>Como pagou</span>
      <Chips label="Como pagou" value={value} onChange={onChange} options={options} />
    </div>
  )
}

/** Dia no calendário. Vazio enquanto a data não está completa. */
export function DayInput({ value, onChange, ...rest }: { value: string; onChange: (day: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return <TextInput type="date" className="pe-day" {...rest} value={value} onChange={(e) => onChange(/^\d{4}-\d{2}-\d{2}$/.test(e.target.value) ? e.target.value : '')} />
}

const weekday = (day: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long' }).format(new Date(`${day}T12:00:00Z`))

/** Prazo do próximo acerto em um toque, ou o dia no calendário. `base` é o dia de onde se conta. */
export function DuePicker({ label, value, onChange, base, presets, noneLabel }: { label: string; value: DueChoice; onChange: (c: DueChoice) => void; base: string; presets?: number[]; noneLabel?: string }) {
  const { settings } = useCurrent()
  const shortcuts = presets ?? [...new Set([15, 30, 45, settings.defaultDueDays])].sort((a, b) => a - b)
  const day = dueDay(value, base)
  const error = dueError(value, base)
  return (
    <div className="field">
      <span className="field-label" aria-hidden>{label}</span>
      <Chips label={label} value={value.kind === 'days' ? String(value.days) : value.kind}
        options={[
          ...shortcuts.map((d) => ({ value: String(d), label: d === 7 ? '1 semana' : `${d} dias` })),
          { value: 'date', label: 'Escolher data' },
          ...(noneLabel ? [{ value: 'none', label: noneLabel }] : []),
        ]}
        onChange={(v) => onChange(v === 'none' ? { kind: 'none' } : v === 'date' ? { kind: 'date', day: day ?? '' } : { kind: 'days', days: Number(v) })} />
      {value.kind === 'date' && <DayInput aria-label={label} aria-invalid={error ? true : undefined} min={base} value={value.day} onChange={(d) => onChange({ kind: 'date', day: d })} />}
      {error ? <p className="field-error" role="alert">{error}</p> : day && <p className="field-hint">{capital(weekday(day))}, {dayWords(day)}</p>}
    </div>
  )
}

/** Onde estamos no caminho. Dá para voltar tocando em um passo já feito. */
export function Steps<T extends string>({ steps, current, onGo }: { steps: { key: T; label: string; ready: boolean }[]; current: T; onGo: (step: T) => void }) {
  const at = steps.findIndex((s) => s.key === current)
  return (
    <ol className="pe-steps no-print" aria-label="Passos">
      {steps.map((s, i) => (
        <li key={s.key} data-state={i < at ? 'done' : i === at ? 'now' : 'next'}>
          <button type="button" disabled={!s.ready} aria-current={i === at ? 'step' : undefined} onClick={() => { if (i !== at) onGo(s.key) }}>
            <span className="pe-step-dot" aria-hidden>{i < at ? <Check size={18} strokeWidth={3} /> : i + 1}</span>
            <span>{s.label}</span>{i < at && <span className="sr"> (pronto)</span>}
          </button>
        </li>
      ))}
    </ol>
  )
}
/** Ao trocar de passo, o leitor de tela e o teclado começam pelo título novo. */
export function StepTitle({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => ref.current?.focus({ preventScroll: true }), [])
  return <h2 className="pe-step-title" ref={ref} tabIndex={-1}>{children}</h2>
}

/** Vendido, voltou e continua, dividindo a barra ao vivo. O texto ao lado diz o mesmo com números. */
export function OutcomeBar({ sold, returned, rest }: { sold: number; returned: number; rest: number }) {
  return (
    <div className="pe-outcome" role="img" aria-label={`Vendeu ${sold}, voltou ${returned}, continua ${rest}`}>
      <i className="pe-fill-sold" style={{ flexGrow: sold }} /><i className="pe-fill-home" style={{ flexGrow: returned }} /><i className="pe-fill-out" style={{ flexGrow: rest }} />
    </div>
  )
}

export function DraftNotice({ onRestart }: { onRestart: () => void }) {
  return (
    <Notice>
      <div className="row wrap between gap-1">
        <span>Continuamos de onde você parou.</span>
        <button type="button" className="pe-textbtn" onClick={onRestart}>Começar de novo</button>
      </div>
    </Notice>
  )
}

/* ---- desfazer ---- */
export type UndoTarget = { id: number; who: string } & (
  | { kind: 'delivery'; qty: number }
  | { kind: 'settlement'; sold: number; returned: number; paidCents: number }
  | { kind: 'payment'; amountCents: number }
)
const undoWords = {
  delivery: { path: 'deliveries', title: 'Desfazer esta entrega?', action: 'Desfazer entrega', done: 'Entrega desfeita. Os produtos voltaram para casa.' },
  settlement: { path: 'settlements', title: 'Desfazer este acerto?', action: 'Desfazer acerto', done: 'Acerto desfeito. Agora dá para fazer de novo.' },
  payment: { path: 'payments', title: 'Desfazer este pagamento?', action: 'Desfazer pagamento', done: 'Pagamento desfeito.' },
}

export function UndoDialog({ target, onClose }: { target: UndoTarget | null; onClose: () => void }) {
  const undo = useSave<unknown, UndoTarget>('POST', (t) => `/${undoWords[t.kind].path}/${t.id}/cancel`, () => undefined)
  if (!target) return null
  const words = undoWords[target.kind]
  const close = () => { undo.reset(); onClose() }
  const run = () => undo.mutate(target, { onSuccess: () => { toast(words.done); close() } })
  return (
    <Confirm open onClose={close} onConfirm={run} busy={undo.isPending} title={words.title} action={words.action}>
      <div className="stack gap-2">
        <UndoEffects target={target} />
        {undo.error && <Notice tone="bad">{undo.error.message}</Notice>}
      </div>
    </Confirm>
  )
}

function UndoEffects({ target: t }: { target: UndoTarget }) {
  if (t.kind === 'delivery')
    return <><p>{t.qty === 1 ? 'O produto sai' : `Os ${t.qty} produtos saem`} da lista de {t.who} e {t.qty === 1 ? 'volta' : 'voltam'} para casa.</p><p className="muted">A entrega continua na história, marcada como desfeita.</p></>
  if (t.kind === 'payment')
    return <><p>O pagamento de {formatMoney(t.amountCents)} deixa de contar, e o que falta receber de {t.who} volta a ser como antes.</p><p className="muted">Ele continua na história, marcado como desfeito.</p></>
  return (
    <>
      <ul className="pe-effects">
        {t.sold > 0 && <li>{capital(products(t.sold))} {t.sold === 1 ? 'sai' : 'saem'} das vendas e {t.sold === 1 ? 'volta' : 'voltam'} a ficar com {t.who}.</li>}
        {t.returned > 0 && <li>{capital(products(t.returned))} que {t.returned === 1 ? 'voltou sai' : 'voltaram saem'} de casa e {t.returned === 1 ? 'fica' : 'ficam'} com {t.who} de novo.</li>}
        {t.paidCents > 0 && <li>O pagamento de {formatMoney(t.paidCents)} deixa de contar.</li>}
      </ul>
      <p className="muted">O acerto continua na história, marcado como desfeito. Depois é só fazer de novo do jeito certo.</p>
    </>
  )
}
export function useUndo() {
  const [target, setTarget] = useState<UndoTarget | null>(null)
  return { ask: setTarget, dialog: <UndoDialog target={target} onClose={() => setTarget(null)} /> }
}
