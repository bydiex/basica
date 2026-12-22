import { useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { loginInput } from '@shared/schemas'
import type { AuthConfig, Me } from '@shared/types'
import { request, useApi } from '@/api/client'
import { useMe } from '@/api/session'
import { Button, Field, LoadError, Notice } from '@/ui'
import { inDesktop, useDesktopSignIn } from './desktop'
import { DesktopExpired, DesktopWaiting } from './DesktopWaiting'
import { AuthHead, AuthLoading, EmailInput, enter, Entering, GoogleLink, GoogleMark, Or, PasswordInput } from './parts'
import { returnPath } from './returnPath'
import { useForm } from './useForm'

const reasons = new Map([
  ['google', 'Não deu para confirmar a sua conta do Google. Tente de novo. Se você recebeu um convite, abra o link do convite outra vez.'],
  ['sem-convite', 'Esta conta do Google ainda não tem acesso. Entre com outra conta ou peça um convite para quem é responsável.'],
  ['inativo', 'O seu acesso está desligado. Fale com quem é responsável pelo negócio.'],
])

export default function LoginPage() {
  const [params] = useSearchParams()
  const { me, error, retry } = useMe()
  const config = useApi<AuthConfig>('/auth/config')
  const desktop = useDesktopSignIn()
  const [typed, setTyped] = useState(false)
  const form = useForm({
    initial: { email: '', password: '' }, schema: loginInput,
    save: async (data) => { const signedIn = await request<Me>('POST', '/auth/login', data); setTyped(true); enter(signedIn) },
  })
  const erro = params.get('erro') ?? ''
  const reason = reasons.get(erro)

  // Com sessão e com erro, a pessoa estava ligando o Google à conta: a explicação aparece lá.
  if (me) return <Entering to={reason && !typed ? `/ajustes/conta?erro=${erro}` : returnPath(params.get('voltar'))} />
  if (config.data?.needsSetup) return <Navigate to={`/primeiro-acesso${reason ? `?erro=${erro}` : ''}`} replace />
  if (!config.data || me === undefined) {
    const failed = config.error ?? error
    return failed ? <LoadError error={failed} retry={() => { void config.refetch(); void retry() }} /> : <AuthLoading />
  }
  if (desktop.code) return <DesktopWaiting code={desktop.code} reopen={desktop.reopen} cancel={desktop.cancel} />
  if (desktop.expired) return <DesktopExpired busy={desktop.starting} start={desktop.start} cancel={desktop.cancel} />

  const { google } = config.data
  return (
    <>
      <AuthHead title="Que bom ver você">Entre para cuidar dos seus produtos.</AuthHead>
      {reason && !form.failure && <Notice tone="warn">{reason}</Notice>}
      {google && (inDesktop()
        ? <Button size="lg" block busy={desktop.starting} onClick={desktop.start}>{!desktop.starting && <GoogleMark />}Entrar com Google pelo navegador</Button>
        : <GoogleLink query={{ voltar: returnPath(params.get('voltar')) }}>Entrar com Google</GoogleLink>)}
      {google && <Or>ou com e-mail e senha</Or>}
      <form className="auth-form" {...form.props}>
        <Field label="E-mail" error={form.errors.email}>{(p) => <EmailInput {...p} {...form.input('email')} />}</Field>
        <Field label="Senha" error={form.errors.password}>{(p) => <PasswordInput {...p} {...form.input('password')} autoComplete="current-password" />}</Field>
        {form.failure && <Notice tone="bad">{form.failure}</Notice>}
        <Button type="submit" size="lg" block variant={google ? 'secondary' : 'primary'} busy={form.busy}>Entrar</Button>
        <p className="small muted">{google ? 'Esqueceu a senha? Use “Entrar com Google”.' : 'Esqueceu a senha? Fale com quem cuida do aplicativo.'}</p>
      </form>
    </>
  )
}
