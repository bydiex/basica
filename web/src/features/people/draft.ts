import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiFailure } from '@/api/client'

const PREFIX = 'basica.v1.'
export const settleDraftKey = (personId: number | string) => `acerto.${personId}`

function read<T>(key: string): Partial<T> | null {
  try {
    const raw = sessionStorage.getItem(PREFIX + key)
    return raw ? JSON.parse(raw) as Partial<T> : null
  } catch { return null }
}
export const hasDraft = (key: string) => read(key) !== null

/**
 * Estado que sobrevive a uma página fechada sem querer. Só guarda depois da primeira
 * mudança, então abrir a tela e sair não deixa rastro. `stillValid` descarta um rascunho
 * que ficou velho.
 */
export function useDraft<T extends object>(key: string, initial: () => T, stillValid: (saved: Partial<T>) => boolean = () => true) {
  const [saved] = useState(() => {
    const found = read<T>(key)
    return found && stillValid(found) ? found : null
  })
  const [restored, setRestored] = useState(saved !== null)
  const [draft, setDraft] = useState<T>(() => ({ ...initial(), ...saved }))
  const touched = useRef(false)

  useEffect(() => {
    if (!touched.current) return
    // Sem espaço ou com o armazenamento bloqueado, a tela segue funcionando sem o rascunho.
    try { sessionStorage.setItem(PREFIX + key, JSON.stringify(draft)) } catch { /* segue sem rascunho */ }
  }, [key, draft])

  const change = useCallback((patch: (now: T) => Partial<T>) => {
    touched.current = true
    setDraft((now) => ({ ...now, ...patch(now) }))
  }, [])
  const clear = useCallback(() => {
    touched.current = false
    try { sessionStorage.removeItem(PREFIX + key) } catch { /* nada guardado */ }
  }, [key])
  const restart = () => { clear(); setDraft(initial()); setRestored(false) }

  return { draft, change, clear, restart, restored }
}

/**
 * O servidor respondeu que não. Sem resposta (internet caiu), pode ter gravado: aí a tela fica
 * como está, para tentar de novo com a mesma chave e não gravar duas vezes.
 */
export const wasRefused = (e: unknown) => e instanceof ApiFailure && e.status >= 400 && e.status < 500

export const settleLabel = (personId: number) => (hasDraft(settleDraftKey(personId)) ? 'Continuar acerto' : 'Fazer acerto')
