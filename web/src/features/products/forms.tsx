import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { useBlocker, type BlockerFunction } from 'react-router'
import { Confirm, Notice, Stepper } from '@/ui'

/** Pergunta antes de sair com coisa digitada. Chame `release()` depois de salvar. */
export function useLeaveGuard(dirty: boolean) {
  const released = useRef(false)
  const blocker = useBlocker(useCallback<BlockerFunction>(({ currentLocation, nextLocation }) =>
    dirty && !released.current && currentLocation.pathname !== nextLocation.pathname, [dirty]))
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { if (!released.current) e.preventDefault() }
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [dirty])
  return {
    release: () => { released.current = true },
    dialog: (
      <Confirm open={blocker.state === 'blocked'} onClose={() => blocker.reset?.()} onConfirm={() => blocker.proceed?.()} title="Sair sem salvar?" action="Sair sem salvar" danger>
        O que você preencheu nesta tela ainda não foi salvo e vai se perder.
      </Confirm>
    ),
  }
}

/** Erro ao salvar: aparece e se coloca à vista, sem apagar o que foi digitado. */
export function Failure({ message }: { message: string | null }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (message) ref.current?.scrollIntoView({ block: 'center' }) }, [message])
  return message ? <div ref={ref}><Notice tone="bad">{message}</Notice></div> : null
}

export function StepField({ label, hint, name, ...stepper }: { label: ReactNode; hint?: ReactNode; name: string; value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  return (
    <div className="field prod-step">
      <span className="field-label" aria-hidden>{label}</span>
      <Stepper label={name} {...stepper} />
      {hint && <p className="field-hint" role="status">{hint}</p>}
    </div>
  )
}
