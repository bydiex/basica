import { Printer, Undo2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { formatDayLong } from '@shared/dates'
import type { Person } from '@shared/types'
import { useCurrent } from '@/api/session'
import { Badge, Button, LinkButton, LogoMark } from '@/ui'
import { firstName, hasPhone } from './lib'
import { WhatsAppButton } from './parts'

/** Veio direto de uma gravação: mostra a confirmação em cima do comprovante. */
export const useJustSaved = () => (useLocation().state as { fresh?: boolean } | null)?.fresh === true

/** Um traço que se desenha. O único momento de festa. */
export function Done({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="pe-done no-print" role="status">
      <svg viewBox="0 0 52 52" width="52" height="52" aria-hidden><circle cx="26" cy="26" r="24" /><path d="M15 27.2l7.6 7.6L37.5 19.6" /></svg>
      <div><p className="pe-done-title">{title}</p><p className="muted">{children}</p></div>
    </div>
  )
}

/** O papel: tudo que a outra pessoa precisa ver, sem depender do resto da tela. */
export function Slip({ title, day, number, canceled, dense, children }: { title: string; day: string; number: string; canceled: boolean; dense: boolean; children: ReactNode }) {
  const { settings } = useCurrent()
  return (
    <article className="pe-slip" data-dense={dense || undefined} data-canceled={canceled || undefined}>
      <header>
        <div className="pe-slip-brand"><LogoMark size={28} /><span className="grow truncate">{settings.storeName}</span><span className="small muted">{number}</span></div>
        <h1>{title}</h1>
        <p className="muted">{formatDayLong(day)} de {day.slice(0, 4)} {canceled && <Badge tone="bad">Desfeito</Badge>}</p>
      </header>
      {children}
    </article>
  )
}

export function ReceiptActions({ person, message, canceled }: { person: Person; message: string; canceled: boolean }) {
  return (
    <div className="pe-receipt-main no-print">
      {!canceled && <WhatsAppButton size="lg" phone={person.phone} text={message}>Enviar pelo WhatsApp</WhatsAppButton>}
      <Button size="lg" variant="secondary" onClick={() => window.print()}><Printer aria-hidden />Imprimir</Button>
      {!canceled && !hasPhone(person.phone) && (
        <p className="small muted">{firstName(person.name)} está sem número aqui. O WhatsApp abre para você escolher o contato, ou <Link to={`/pessoas/${person.id}/editar`}>anote o número</Link>.</p>
      )}
    </div>
  )
}

export function ReceiptMore({ person, undoLabel, onUndo, note, children }: { person: Person; undoLabel: string; onUndo?: () => void; note?: string; children?: ReactNode }) {
  return (
    <div className="pe-receipt-more no-print">
      {!person.archived && <LinkButton variant="secondary" to={`/entregar?pessoa=${person.id}`}>Entregar mais para {firstName(person.name)}</LinkButton>}
      {onUndo && <Button variant="secondary" onClick={onUndo}><Undo2 aria-hidden />{undoLabel}</Button>}
      {children}
      {note && <p className="small muted">{note}</p>}
    </div>
  )
}
