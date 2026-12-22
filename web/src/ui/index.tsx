import { AlertTriangle, ArrowLeft, Check, Info, Minus, Package, Plus, Search, X } from 'lucide-react'
import {
  useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type ButtonHTMLAttributes, type ComponentType, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes,
} from 'react'
import { Link, type LinkProps } from 'react-router'
import { formatMoney, parseMoney } from '@shared/money'

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger'
type Look = { variant?: Variant; size?: 'md' | 'lg'; block?: boolean }
const look = ({ variant = 'primary', size, block }: Look, extra = '') =>
  `btn btn-${variant}${size === 'lg' ? ' btn-lg' : ''}${block ? ' btn-block' : ''} ${extra}`.trim()

export function Button({ variant, size, block, busy, children, className, disabled, type = 'button', ...rest }: Look & { busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={look({ variant, size, block }, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy && <span className="spinner" aria-hidden />}{children}
    </button>
  )
}
export function LinkButton({ variant, size, block, className, ...rest }: Look & LinkProps) {
  return <Link className={look({ variant, size, block }, className)} {...rest} />
}
/** Botão só com ícone: o rótulo é obrigatório porque é o que o leitor de tela fala. */
export function IconButton({ label, children, className = '', ...rest }: { label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>{children}</button>
}

export function Field({ label, hint, error, children, optional }: { label: ReactNode; hint?: ReactNode; error?: string; optional?: boolean; children: (p: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode }) {
  const id = useId()
  const describedBy = error ? `${id}-e` : hint ? `${id}-h` : undefined
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}{optional && <span className="muted" style={{ fontWeight: 400 }}> (se quiser)</span>}</label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {error ? <p className="field-error" id={`${id}-e`} role="alert">{error}</p> : hint ? <p className="field-hint" id={`${id}-h`}>{hint}</p> : null}
    </div>
  )
}
export const TextInput = ({ className = '', ...p }: InputHTMLAttributes<HTMLInputElement>) => <input className={`input ${className}`} {...p} />
export const TextArea = ({ className = '', ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={`input ${className}`} {...p} />

/** Valor em centavos. Vazio = null. Escreve do jeito brasileiro (12,50). */
export function MoneyInput({ value, onChange, onBlur, ...rest }: { value: number | null; onChange: (cents: number | null) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const show = (v: number | null) => (v === null ? '' : formatMoney(v).replace(/[R$\s\u00a0]/g, ''))
  const [text, setText] = useState(() => show(value))
  const last = useRef(value)
  useEffect(() => { if (value !== last.current) { last.current = value; setText(show(value)) } }, [value])
  return (
    <div className="input-affix">
      <span className="affix" aria-hidden>R$</span>
      <input className="input num" inputMode="decimal" autoComplete="off" placeholder="0,00" {...rest} value={text}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const next = e.target.value.replace(/[^\d.,]/g, '')
          setText(next); last.current = parseMoney(next); onChange(last.current)
        }}
        onBlur={(e) => { setText(show(last.current)); onBlur?.(e) }} />
    </div>
  )
}

export function Stepper({ value, onChange, min = 0, max = 99_999, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  const clamp = (n: number) => Math.min(max, Math.max(min, Number.isFinite(n) ? Math.trunc(n) : min))
  // O que está sendo digitado aparece como foi digitado, mesmo vazio, e vira o número valendo ao sair do campo.
  const [typed, setTyped] = useState<string | null>(null)
  const type = (digits: string) => { setTyped(Number(digits) > max ? null : digits); onChange(clamp(Number(digits))) }
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`Diminuir ${label}`} disabled={value <= min} onClick={() => onChange(clamp(value - 1))}><Minus size={21} /></button>
      <input inputMode="numeric" pattern="[0-9]*" aria-label={label} value={typed ?? value} onFocus={(e) => e.currentTarget.select()} onBlur={() => setTyped(null)} onChange={(e) => type(e.target.value.replace(/\D/g, ''))} />
      <button type="button" aria-label={`Aumentar ${label}`} disabled={value >= max} onClick={() => onChange(clamp(value + 1))}><Plus size={21} /></button>
    </div>
  )
}
export function SearchInput({ value, onChange, label, ...rest }: { value: string; onChange: (v: string) => void; label: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return <div className="input-affix grow"><span className="affix" aria-hidden><Search /></span><input className="input" type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} {...rest} /></div>
}
/** Escolha única em botões. */
export function Chips<T extends string>({ value, onChange, options, label }: { value: T | null; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string }) {
  return <div className="chips" role="group" aria-label={label}>{options.map((o) => <button key={o.value} type="button" className="chip" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
}

export function PageHeader({ title, children, back, backLabel = 'Voltar', actions }: { title: ReactNode; children?: ReactNode; back?: string; backLabel?: string; actions?: ReactNode }) {
  useEffect(() => { if (typeof title === 'string') document.title = `${title} | Básica` }, [title])
  return (
    <header>
      {back && <Link className="back no-print" to={back}><ArrowLeft size={20} aria-hidden /> {backLabel}</Link>}
      <div className="page-head"><div className="grow"><h1>{title}</h1>{children && <p>{children}</p>}</div>{actions && <div className="row gap-1 wrap no-print">{actions}</div>}</div>
    </header>
  )
}
export function Section({ title, action, children }: { title?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return <section className="section">{(title || action) && <div className="section-head"><h2>{title}</h2>{action}</div>}{children}</section>
}
/** Linha de lista: vira link com `to`, botão com `onClick`. */
export function Item({ to, onClick, lead, title, sub, end }: { to?: string; onClick?: () => void; lead?: ReactNode; title: ReactNode; sub?: ReactNode; end?: ReactNode }) {
  const inner = <>{lead}<span className="grow stack"><span className="item-title">{title}</span>{sub && <span className="item-sub">{sub}</span>}</span>{end && <span className="item-end">{end}</span>}</>
  return <li>{to ? <Link className="item" to={to}>{inner}</Link> : onClick ? <button type="button" className="item" onClick={onClick}>{inner}</button> : <div className="item">{inner}</div>}</li>
}
export const Stat = ({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) =>
  <div className="stat"><span className="stat-label">{label}</span><span className="stat-value">{value}</span>{sub && <span className="small muted">{sub}</span>}</div>
export const Badge = ({ tone, children }: { tone?: 'ok' | 'warn' | 'bad' | 'accent' | 'home' | 'out'; children: ReactNode }) => <span className={`badge${tone ? ` badge-${tone}` : ''}`}>{children}</span>
export function Notice({ tone, children }: { tone?: 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  const Icon = tone === 'ok' ? Check : tone ? AlertTriangle : Info
  return <div className={`notice${tone ? ` notice-${tone}` : ''}`} role={tone === 'bad' ? 'alert' : undefined}><Icon aria-hidden /><div className="grow">{children}</div></div>
}
export function Empty({ icon: Icon = Package, title, children, action }: { icon?: ComponentType; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty"><div className="empty-art" aria-hidden><Icon /></div><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>
}
export const Skeleton = ({ height = 20, width = '100%' }: { height?: number; width?: number | string }) => <div className="skeleton" style={{ height, width }} aria-hidden />
export const LoadingList = ({ rows = 5 }: { rows?: number }) =>
  <div className="stack gap-2" role="status" aria-label="Carregando">{Array.from({ length: rows }, (_, i) => <div className="row gap-2" key={i} style={{ minHeight: 60 }}><Skeleton width={52} height={52} /><div className="grow stack gap-1"><Skeleton width="55%" height={16} /><Skeleton width="32%" height={14} /></div></div>)}</div>
export function LoadError({ error, retry }: { error: Error; retry: () => void }) {
  return <Empty icon={AlertTriangle} title="Não deu para carregar" action={<Button onClick={retry}>Tentar de novo</Button>}>{error.message}</Empty>
}

export function Thumb({ url, name, size = 52 }: { url: string | null; name: string; size?: number }) {
  return <span className="thumb" style={{ width: size, height: size }}>{url ? <img src={url} alt="" loading="lazy" decoding="async" /> : <Package size={size * 0.45} aria-label={`${name} sem foto`} />}</span>
}
/** Mesma pessoa, mesma cor, em qualquer tela. */
export function personColor(id: number) {
  const hue = [325, 172, 34, 220, 350, 90, 265, 195, 12, 145][id % 10]!
  return { solid: `oklch(0.58 0.12 ${hue})`, soft: `oklch(0.93 0.035 ${hue})`, ink: `oklch(0.38 0.1 ${hue})` }
}
export const initials = (name: string) => { const p = name.trim().split(/\s+/); return ((p[0]?.[0] ?? '') + (p.length > 1 ? p.at(-1)![0] : '')).toUpperCase() }
export function Avatar({ id, name, url, size = 48 }: { id: number; name: string; url?: string | null; size?: number }) {
  const c = personColor(id)
  return <span className="avatar" aria-hidden style={{ width: size, height: size, background: c.soft, color: c.ink, fontSize: size * 0.36 }}>{url ? <img src={url} alt="" referrerPolicy="no-referrer" /> : initials(name)}</span>
}
/** Barra dividida em partes: onde está cada produto. */
export function Split({ parts, label, height }: { parts: { key: string | number; value: number; color: string }[]; label: string; height?: number }) {
  return <div className="split" role="img" aria-label={label} style={{ height }}>{parts.filter((p) => p.value > 0).map((p) => <i key={p.key} style={{ flex: `${p.value} 0 0`, background: p.color }} />)}</div>
}
/** Número que corre até o valor novo. */
export function Rolling({ value, format = String }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useLayoutEffect(() => {
    const start = from.current
    if (start === value) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) { from.current = value; setShown(value); return }
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 450)
      const now = Math.round(start + (value - start) * (1 - (1 - k) ** 3))
      from.current = now; setShown(now)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <span className="num">{format(shown)}</span>
}
export const Money = ({ cents, animate }: { cents: number; animate?: boolean }) => animate ? <Rolling value={cents} format={formatMoney} /> : <span className="num">{formatMoney(cents)}</span>

export function Dialog({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    if (!open) return
    const d = ref.current
    const opener = document.activeElement
    if (d && !d.open) d.showModal()
    return () => { d?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus() }
  }, [open])
  if (!open) return null
  return (
    <dialog ref={ref} className="dialog" aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); onClose() }} onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="dialog-head"><h2 id={titleId}>{title}</h2><IconButton label="Fechar" onClick={onClose}><X /></IconButton></div>
      <div className="dialog-body">{children}</div>
      {footer && <div className="dialog-foot">{footer}</div>}
    </dialog>
  )
}
/** Pergunta antes do que não dá para voltar atrás. O botão diz o que vai acontecer. */
export function Confirm({ open, onClose, onConfirm, title, children, action, danger, busy }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; children: ReactNode; action: string; danger?: boolean; busy?: boolean }) {
  return <Dialog open={open} onClose={onClose} title={title} footer={<><Button variant="secondary" onClick={onClose}>Voltar</Button><Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>{action}</Button></>}><div>{children}</div></Dialog>
}

interface ToastItem { id: number; text: string; tone: 'ok' | 'bad'; action?: { label: string; run: () => void } }
let toasts: ToastItem[] = []
const listeners = new Set<() => void>()
const setToasts = (next: ToastItem[]) => { toasts = next; listeners.forEach((l) => l()) }
export function toast(text: string, o: { tone?: 'ok' | 'bad'; action?: ToastItem['action'] } = {}) {
  const id = Date.now() + Math.random()
  setToasts([...toasts.slice(-2), { id, text, tone: o.tone ?? 'ok', action: o.action }])
  setTimeout(() => setToasts(toasts.filter((t) => t.id !== id)), o.action ? 9000 : 5000)
}
export const toastError = (e: unknown) => toast(e instanceof Error ? e.message : 'Algo deu errado. Tente de novo.', { tone: 'bad' })
export function Toaster() {
  const items = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => toasts)
  const ref = useRef<HTMLDivElement>(null)
  // Reabrir a cada aviso o põe por cima de um diálogo que já esteja aberto.
  useEffect(() => { const el = ref.current; if (el?.matches(':popover-open')) el.hidePopover(); el?.showPopover() }, [items])
  return <div ref={ref} popover="manual" className="toasts no-print" role="status" aria-live="polite">{items.map((t) => <div className="toast" key={t.id}>{t.tone === 'ok' ? <Check size={22} aria-hidden /> : <AlertTriangle size={22} aria-hidden />}<span>{t.text}</span>{t.action && <button type="button" onClick={() => { t.action!.run(); setToasts(toasts.filter((x) => x.id !== t.id)) }}>{t.action.label}</button>}</div>)}</div>
}

export function LogoMark({ size = 34 }: { size?: number }) {
  return <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden><rect width="64" height="64" rx="15" fill="#7b2d6b" /><rect x="25" y="11" width="14" height="8" rx="2.5" fill="#e3c5dd" /><path d="M28 19h8v5.2c8 1.8 14 8.9 14 17.3C50 51.7 42 56 32 56s-18-4.3-18-14.5C14 33.1 20 26 28 24.2z" fill="#fff" /><path d="M14.6 38.5C20 34.5 26 36 32 39s12 4.5 17.7 1c.2.8.3 1.6.3 2.5C50 52 42 56 32 56s-18-4.3-18-14.5c0-1 .2-2 .6-3z" fill="#bd83b1" /></svg>
}
