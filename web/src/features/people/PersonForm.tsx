import { useEffect, useRef, useState } from 'react'
import { commissionOf } from '@shared/rules'
import type { personInput, In } from '@shared/schemas'
import type { Person } from '@shared/types'
import { ApiFailure, useSave } from '@/api/client'
import { useCurrent } from '@/api/session'
import { Button, Field, Notice, TextArea, TextInput } from '@/ui'
import { maskPhone, parsePercent, percentText, phoneDigits, tidyMoney } from './lib'

type PersonData = In<typeof personInput>

/** `short` pede só o que é preciso para entregar agora: nome, WhatsApp e comissão. */
export function PersonForm({ person, startName = '', short, submitLabel, onDone, onCancel }: {
  person?: Person; startName?: string; short?: boolean; submitLabel: string; onDone: (saved: Person) => void; onCancel?: () => void
}) {
  const { settings } = useCurrent()
  const [form, setForm] = useState(() => ({
    name: person?.name ?? startName, phone: maskPhone(person?.phone ?? ''), city: person?.city ?? '',
    percent: percentText(person?.commissionBp ?? settings.defaultCommissionBp), note: person?.note ?? '',
  }))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const box = useRef<HTMLFormElement>(null)
  const create = useSave<Person, PersonData>('POST', '/people')
  const update = useSave<Person, PersonData>('PATCH', `/people/${person?.id}`)
  const save = person ? update : create
  const set = (patch: Partial<typeof form>) => setForm((now) => ({ ...now, ...patch }))

  useEffect(() => { box.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus() }, [errors])

  const submit = async () => {
    const commissionBp = parsePercent(form.percent)
    const digits = phoneDigits(form.phone).length
    const found: Record<string, string> = {}
    if (!form.name.trim()) found.name = 'Escreva o nome da pessoa.'
    if (digits > 0 && digits < 10) found.phone = 'Faltam números. Escreva com o DDD, como (31) 99999-9999.'
    if (commissionBp === null) found.commissionBp = 'Escreva um número de 0 a 100.'
    setErrors(found)
    if (commissionBp === null || Object.keys(found).length > 0) return
    try {
      onDone(await save.mutateAsync({ name: form.name, phone: maskPhone(form.phone) || null, city: form.city, note: form.note, commissionBp }))
    } catch (e) {
      if (e instanceof ApiFailure) setErrors(e.fields)
    }
  }

  return (
    <form ref={box} className="stack gap-3 pe-form" noValidate onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <Field label="Nome" error={errors.name}>
        {(p) => <TextInput {...p} value={form.name} maxLength={120} autoComplete="off" autoCapitalize="words" autoFocus={!person} onChange={(e) => set({ name: e.target.value })} />}
      </Field>
      <Field label="WhatsApp" optional error={errors.phone} hint="Com o DDD. Serve para mandar o resumo da entrega e do acerto.">
        {(p) => (
          <TextInput {...p} type="tel" inputMode="tel" autoComplete="off" placeholder="(31) 99999-9999" value={form.phone}
            onChange={(e) => {
              const { value, selectionStart } = e.target
              // Corrigindo no meio do número, a máscara espera para o cursor não pular.
              set({ phone: selectionStart === value.length ? maskPhone(value) : value })
            }}
            onBlur={() => set({ phone: maskPhone(form.phone) })} />
        )}
      </Field>
      {!short && (
        <Field label="Cidade" optional error={errors.city}>
          {(p) => <TextInput {...p} value={form.city} maxLength={80} autoComplete="off" autoCapitalize="words" onChange={(e) => set({ city: e.target.value })} />}
        </Field>
      )}
      <Field label="Comissão" error={errors.commissionBp} hint={<CommissionExample percent={form.percent} />}>
        {(p) => (
          <div className="pe-percent">
            <TextInput {...p} className="num" inputMode="decimal" autoComplete="off" maxLength={6} value={form.percent}
              onFocus={(e) => e.currentTarget.select()} onChange={(e) => set({ percent: e.target.value.replace(/[^\d.,]/g, '') })} />
            <span aria-hidden>%</span>
          </div>
        )}
      </Field>
      {person && parsePercent(form.percent) !== person.commissionBp && (
        <p className="small muted">A comissão nova vale para as próximas entregas. O que já está com a pessoa continua com a comissão combinada antes.</p>
      )}
      {!short && (
        <Field label="Anotação" optional error={errors.note} hint="Só você vê. Um endereço, uma referência, o que quiser lembrar.">
          {(p) => <TextArea {...p} value={form.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} />}
        </Field>
      )}
      {save.error && <Notice tone="bad">{save.error.message}</Notice>}
      <div className="row gap-2 wrap">
        <Button type="submit" size="lg" busy={save.isPending}>{submitLabel}</Button>
        {onCancel && <Button variant="secondary" size="lg" onClick={onCancel}>Voltar</Button>}
      </div>
    </form>
  )
}

function CommissionExample({ percent }: { percent: string }) {
  const bp = parsePercent(percent)
  if (bp === null) return 'A parte que fica com a pessoa em cada venda.'
  const keeps = commissionOf(10_000, bp)
  return (
    <span aria-live="polite">
      Vendeu R$ 100, {keeps > 0 ? <>fica com <strong>{tidyMoney(keeps)}</strong> e paga</> : 'paga'} <strong>{tidyMoney(10_000 - keeps)}</strong> para você.
    </span>
  )
}
