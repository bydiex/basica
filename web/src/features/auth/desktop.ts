import { useEffect, useState } from 'react'
import type { DesktopClaim, DesktopStart } from '@shared/types'
import { queryClient, request } from '@/api/client'
import { toastError } from '@/ui'
import { challengeOf, newVerifier } from './pkce'

/** A janela do aplicativo do computador se apresenta com esta marca. */
export const inDesktop = () => '__BASICA_DESKTOP__' in window

const EVERY = 2000
type Attempt = DesktopStart & { verifier: string }

// O aplicativo desvia window.open para o navegador do sistema, onde o Google aceita entrar.
const openBrowser = ({ ticket }: Attempt) => { window.open(`${location.origin}/entrar-no-aplicativo?ticket=${encodeURIComponent(ticket)}`, '_blank') }

/** Entrar no aplicativo confirmando no navegador. Quando confirma, o /auth/me passa a ter alguém. */
export function useDesktopSignIn() {
  const [pending, setPending] = useState<Attempt | null>(null)
  const [starting, setStarting] = useState(false)
  const [expired, setExpired] = useState(false)

  useEffect(() => {
    if (!pending) return
    let live = true
    let timer = 0
    const claim = async () => {
      // Queda de internet no meio da espera não desiste: tenta de novo na próxima volta.
      const { status } = await request<DesktopClaim>('POST', '/auth/desktop/claim', { ticket: pending.ticket, verifier: pending.verifier })
        .catch((): DesktopClaim => ({ status: 'pending' }))
      if (status === 'ok') await queryClient.invalidateQueries({ queryKey: ['/auth/me'] })
      if (!live) return
      if (status === 'pending') { timer = window.setTimeout(claim, EVERY); return }
      setPending(null)
      setExpired(status === 'expired')
    }
    timer = window.setTimeout(claim, EVERY)
    return () => { live = false; clearTimeout(timer) }
  }, [pending])

  const start = async () => {
    setStarting(true)
    try {
      const verifier = newVerifier()
      const next = { ...await request<DesktopStart>('POST', '/auth/desktop/start', { challenge: await challengeOf(verifier) }), verifier }
      setExpired(false)
      setPending(next)
      openBrowser(next)
    } catch (e) { toastError(e) } finally { setStarting(false) }
  }
  return {
    code: pending?.code ?? null, starting, expired, start,
    reopen: () => { if (pending) openBrowser(pending) },
    cancel: () => { setPending(null); setExpired(false) },
  }
}
