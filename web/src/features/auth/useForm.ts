import { useEffect, useRef, useState, type ChangeEvent, type SubmitEvent } from 'react'
import type { z } from 'zod'
import { ApiFailure } from '@/api/client'

/**
 * Formulário de texto: confere na tela, mostra o erro em cada campo (o da tela ou o da API) e leva o foco ao primeiro.
 * `save` pode devolver os valores com que o formulário fica depois de salvar.
 */
export function useForm<V extends Record<string, string>, O>({ initial, schema, save }: {
  initial: V; schema: z.ZodType<O>; save: (data: O) => Promise<V | void>
}) {
  const ref = useRef<HTMLFormElement>(null)
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [refusals, setRefusals] = useState(0)

  useEffect(() => {
    if (refusals) ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [refusals])

  const refuse = (fields: Record<string, string>, message: string | null = null) => {
    setErrors(fields); setFailure(message); setRefusals((n) => n + 1)
  }
  const set = <K extends keyof V & string>(key: K, value: V[K]) => {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => ({ ...e, [key]: '' }))
  }
  const onSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const parsed = schema.safeParse(values)
    if (!parsed.success) {
      const fields: Record<string, string> = {}
      for (const issue of parsed.error.issues) fields[String(issue.path[0])] ??= issue.message
      return refuse(fields)
    }
    setBusy(true); setErrors({}); setFailure(null)
    try {
      const next = await save(parsed.data)
      if (next) setValues(next)
    } catch (e) {
      const fields = e instanceof ApiFailure ? e.fields : {}
      const onScreen = Object.keys(fields).some((key) => key in values)
      refuse(fields, onScreen ? null : e instanceof Error ? e.message : 'Algo deu errado. Tente de novo.')
    } finally { setBusy(false) }
  }

  return {
    values, errors, failure, busy, set, refuse,
    props: { ref, onSubmit, noValidate: true },
    input: <K extends keyof V & string>(key: K) => ({
      name: key, value: values[key], onChange: (e: ChangeEvent<HTMLInputElement>) => set(key, e.target.value as V[K]),
    }),
  }
}
