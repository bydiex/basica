import { Copy, MessageCircle } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { Button, Field, TextInput, toast } from '@/ui'

/** Link que só aparece uma vez: mandar pelo WhatsApp ou copiar. Recebe o foco quando surge. */
export function ShareLink({ title, children, label, url, message, done, onDone }: {
  title: string; children: ReactNode; label: string; url: string; message: string; done: string; onDone: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const field = useRef<HTMLDivElement>(null)
  useEffect(() => heading.current?.focus(), [url])
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast('Link copiado.') } catch {
      field.current?.querySelector('input')?.select()
      toast('Não deu para copiar sozinho. O link está marcado, é só copiar.', { tone: 'bad' })
    }
  }
  return (
    <div className="settings-form">
      <div className="stack gap-1">
        <h3 ref={heading} tabIndex={-1}>{title}</h3>
        <p>{children} Por segurança, ele só aparece agora.</p>
      </div>
      <div ref={field}><Field label={label}>{(p) => <TextInput {...p} readOnly value={url} onFocus={(e) => e.currentTarget.select()} />}</Field></div>
      <div className="settings-share">
        <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden />Enviar pelo WhatsApp</a>
        <Button variant="secondary" onClick={copy}><Copy aria-hidden />Copiar</Button>
        <Button variant="quiet" onClick={onDone}>{done}</Button>
      </div>
    </div>
  )
}
