import { ChevronDown } from 'lucide-react'
import { useMemo, useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router'
import { commissionOf } from '@shared/rules'
import { formatMoney, formatPercent } from '@shared/money'
import { fold } from '@shared/text'
import type { Product } from '@shared/types'
import { ApiFailure } from '@/api/client'
import { useCurrent } from '@/api/session'
import { Button, Field, MoneyInput, TextInput } from '@/ui'
import { usedValues, useProducts } from './data'
import { Failure, StepField, useLeaveGuard } from './forms'
import { usePhoto } from './photo'
import { PhotoInput } from './PhotoInput'
import './products.css'

export interface Draft {
  name: string; priceCents: number | null; costCents: number | null
  brand: string; category: string; code: string; minStock: number; initialStock: number
}
export type Filled = Omit<Draft, 'priceCents' | 'costCents'> & { priceCents: number; costCents: number; photoId: string | null }

const DETAILS = ['costCents', 'brand', 'category', 'code', 'minStock']

export function ProductForm({ start, product, submitLabel, onSave, onSaved }: {
  start: Draft; product?: Product; submitLabel: string; onSave: (filled: Filled) => Promise<Product>; onSaved: (saved: Product) => void
}) {
  const { settings } = useCurrent()
  const { data: products = [] } = useProducts()
  const [draft, setDraft] = useState(start)
  const [initial] = useState(start)
  const [open, setOpen] = useState(Boolean(start.brand || start.category || start.code || start.costCents))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const photo = usePhoto({ id: product?.photoId ?? null, url: product?.photoUrl ?? null })
  const dirty = photo.changed || JSON.stringify(draft) !== JSON.stringify(initial)
  const guard = useLeaveGuard(dirty)

  const brands = useMemo(() => usedValues(products, 'brand'), [products])
  const categories = useMemo(() => usedValues(products, 'category'), [products])
  const twin = busy ? undefined : products.find((p) => p.id !== product?.id && draft.name.trim() && fold(p.name) === fold(draft.name))

  const change = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }))
    setErrors((e) => ({ ...e, [key]: '' }))
  }
  const show = (found: Record<string, string>) => {
    flushSync(() => { setErrors(found); if (DETAILS.some((k) => found[k])) setOpen(true) })
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const { priceCents, costCents } = draft
    const missing: Record<string, string> = {}
    if (!draft.name.trim()) missing.name = 'Escreva o nome do produto.'
    if (!priceCents) missing.priceCents = 'Escreva por quanto você vende.'
    if (!priceCents || missing.name) return show(missing)
    setBusy(true)
    setFailure(null)
    try {
      const photoId = await photo.ready()
      const saved = await onSave({ ...draft, priceCents, costCents: costCents ?? 0, photoId })
      guard.release()
      onSaved(saved)
    } catch (error) {
      setBusy(false)
      setFailure(error instanceof Error ? error.message : 'Não deu para salvar. Tente de novo.')
      if (error instanceof ApiFailure && Object.keys(error.fields).length > 0) show(error.fields)
    }
  }

  return (
    <form className="prod-form" ref={form} onSubmit={submit} noValidate>
      <PhotoInput photo={photo} />
      <div className="stack gap-3">
        <Field label="Nome" error={errors.name} hint={twin && <>Você já tem um produto com este nome. <Link to={`/produtos/${twin.id}`}>Ver o que já existe</Link></>}>
          {(p) => <TextInput {...p} value={draft.name} onChange={(e) => change('name', e.target.value)} maxLength={120} autoComplete="off" autoCapitalize="sentences" enterKeyHint="next" placeholder="Ex.: Malbec 100 ml" />}
        </Field>
        <Field label="Preço de venda" error={errors.priceCents}>
          {(p) => <div className="prod-money"><MoneyInput {...p} value={draft.priceCents} onChange={(v) => change('priceCents', v)} /></div>}
        </Field>
        {!product && <StepField label="Quantos você tem em casa agora?" name="quantos você tem em casa" value={draft.initialStock} onChange={(n) => change('initialStock', n)} />}

        <details className="prod-more" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary><ChevronDown size={22} aria-hidden />Mais detalhes</summary>
          <div className="stack gap-3">
            <Field label="Quanto custou para você" optional error={errors.costCents}>
              {(p) => <div className="prod-money"><MoneyInput {...p} value={draft.costCents} onChange={(v) => change('costCents', v)} /></div>}
            </Field>
            {draft.priceCents && draft.costCents ? <Leftover price={draft.priceCents} cost={draft.costCents} commissionBp={settings.defaultCommissionBp} /> : null}
            <Field label="Marca" optional error={errors.brand}>
              {(p) => <Suggest {...p} value={draft.brand} options={brands} onChange={(v) => change('brand', v)} maxLength={80} />}
            </Field>
            <Field label="Categoria" optional error={errors.category} hint={categories.length ? undefined : 'Ex.: Perfume, Creme, Maquiagem.'}>
              {(p) => <Suggest {...p} value={draft.category} options={categories} onChange={(v) => change('category', v)} maxLength={60} />}
            </Field>
            <Field label="Código" optional error={errors.code} hint="O número do código de barras ou da revista. Serve para achar o produto na busca.">
              {(p) => <TextInput {...p} value={draft.code} onChange={(e) => change('code', e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} maxLength={60} autoComplete="off" />}
            </Field>
            <StepField label="Avisar quando tiver poucos" name="quantos em casa para avisar" value={draft.minStock} onChange={(n) => change('minStock', n)}
              hint={draft.minStock === 0 ? 'Sem aviso para este produto.' : draft.minStock === 1 ? 'Avisa quando sobrar 1 ou nenhum em casa.' : `Avisa quando sobrarem ${draft.minStock} ou menos em casa.`} />
          </div>
        </details>
        <Failure message={failure} />
      </div>
      <div className="actionbar prod-form-save"><Button type="submit" size="lg" busy={busy}>{busy && photo.sending ? 'Enviando a foto' : submitLabel}</Button></div>
      {guard.dialog}
    </form>
  )
}

/** Quanto sobra por unidade, vendendo ela mesma ou por outra pessoa. */
function Leftover({ price, cost, commissionBp }: { price: number; cost: number; commissionBp: number }) {
  const own = price - cost
  const shared = own - commissionOf(price, commissionBp)
  const say = (cents: number) => <strong className={cents < 0 ? 'prod-loss' : undefined}>{cents < 0 ? `você perde ${formatMoney(-cents)}` : cents === 0 ? 'não sobra nada' : `sobra ${formatMoney(cents)}`}</strong>
  return (
    <p className="prod-leftover" role="status">
      Em cada venda sua, {say(own)}.
      {commissionBp > 0 && <> Quando outra pessoa vende com {formatPercent(commissionBp)} de comissão, {say(shared)}.</>}
    </p>
  )
}

/** Campo livre com atalhos para o que já foi usado antes. */
function Suggest({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: string[]; maxLength: number; id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) {
  const typed = fold(value)
  const shown = options.filter((o) => fold(o) !== typed && fold(o).includes(typed)).slice(0, 6)
  return (
    <>
      <TextInput {...rest} value={value} autoComplete="off" autoCapitalize="words" onChange={(e) => onChange(e.target.value)}
        onBlur={() => { const same = options.find((o) => fold(o) === typed); if (same && same !== value) onChange(same) }} />
      {shown.length > 0 && <div className="chips" role="group" aria-label="Já usados">{shown.map((o) => <button key={o} type="button" className="chip" onClick={() => onChange(o)}>{o}</button>)}</div>}
    </>
  )
}
