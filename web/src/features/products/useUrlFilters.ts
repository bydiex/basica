import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'

/** Filtros que moram no endereço: voltar, recarregar e mandar o link abrem a mesma lista. */
export function useUrlFilters() {
  const [params, setParams] = useSearchParams()
  const set = (changes: Record<string, string | null>) => setParams((now) => {
    const next = new URLSearchParams(now)
    for (const [key, value] of Object.entries(changes)) if (value) next.set(key, value); else next.delete(key)
    return next
  }, { replace: true, preventScrollReset: true })
  return { params, set }
}

/** Texto que responde na hora e vai para o endereço quando a pessoa para de digitar. */
export function useUrlText(key: string) {
  const { params, set } = useUrlFilters()
  const inUrl = params.get(key) ?? ''
  const written = useRef(inUrl)
  const latestSet = useRef(set)
  const [text, setText] = useState(inUrl)
  useEffect(() => { latestSet.current = set })
  useEffect(() => { if (inUrl !== written.current) { written.current = inUrl; setText(inUrl) } }, [inUrl])
  useEffect(() => {
    if (text === written.current) return
    const timer = setTimeout(() => { written.current = text; latestSet.current({ [key]: text }) }, 250)
    return () => clearTimeout(timer)
  }, [key, text])
  return [text, setText] as const
}
