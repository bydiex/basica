import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useRef, useState, type AnchorHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { Navigate } from 'react-router'
import type { Me } from '@shared/types'
import { queryClient } from '@/api/client'
import { IconButton, Skeleton, TextInput } from '@/ui'
import './auth.css'

/** Guarda quem entrou. As telas de chegada percebem e seguem adiante. */
export function enter(me: Me) { queryClient.setQueryData(['/auth/me'], me) }

export const Entering = ({ to = '/' }: { to?: string }) =>
  <><Navigate to={to} replace /><p className="muted" role="status">Entrando…</p></>

/** `focus`: a tela mudou sem trocar de página, então o leitor de tela precisa saber. */
export function AuthHead({ title, children, focus }: { title: string; children?: ReactNode; focus?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => { document.title = `${title} | Básica` }, [title])
  useEffect(() => { if (focus) ref.current?.focus() }, [focus, title])
  return <div className="auth-head"><h1 ref={ref} tabIndex={focus ? -1 : undefined}>{title}</h1>{children && <p>{children}</p>}</div>
}

export const AuthLoading = () => (
  <div className="stack gap-3" role="status" aria-label="Carregando">
    <Skeleton height={42} width="72%" /><Skeleton width="90%" /><Skeleton height={56} /><Skeleton height={48} /><Skeleton height={48} />
  </div>
)

export const Or = ({ children }: { children: ReactNode }) => <p className="auth-or">{children}</p>

/** Navegação de verdade (sai do site), por isso não é um Link. */
export function GoogleLink({ query, children, ...rest }: { query: Record<string, string>; children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a className="btn btn-primary btn-lg btn-block" href={`/api/auth/google?${new URLSearchParams(query)}`} {...rest}>
      <GoogleMark />{children}
    </a>
  )
}
export const GoogleMark = () => (
  <span className="auth-google" aria-hidden>
    <svg viewBox="0 0 48 48">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  </span>
)

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false)
  return (
    <div className="auth-password">
      <TextInput {...props} type={shown ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} maxLength={200} />
      <IconButton label={shown ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setShown(!shown)}>{shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}</IconButton>
    </div>
  )
}
export const EmailInput = (props: InputHTMLAttributes<HTMLInputElement>) =>
  <TextInput {...props} type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={200} />

export const Code = ({ value }: { value: string }) => (
  <p className="auth-code"><span className="sr">{[...value].join(' ')}</span>{[...value].map((digit, i) => <b key={i} aria-hidden>{digit}</b>)}</p>
)
