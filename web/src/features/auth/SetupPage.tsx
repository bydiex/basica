import { useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { setupInput } from '@shared/schemas'
import type { AuthConfig, Me } from '@shared/types'
import { ApiFailure, request, useApi } from '@/api/client'
import { useMe } from '@/api/session'
import { Button, Field, LoadError, Notice, TextInput } from '@/ui'
import { inDesktop } from './desktop'
import { googleReasons } from './googleReasons'
import { AuthHead, AuthLoading, EmailInput, enter, Entering, GoogleLink, Or, PasswordInput } from './parts'
import { useForm } from './useForm'

export default function SetupPage() {
  const [params] = useSearchParams()
  const linkCode = params.get('codigo') ?? ''
  const erro = params.get('erro') ?? ''
  // Neste passo, só o código errado deixa a conta do Google de fora.
  const wrongCode = erro === 'sem-convite'
  const reason = wrongCode ? 'O código do primeiro acesso não confere. Abra de novo o link que você recebeu.' : googleReasons.get(erro)
  const [askCode, setAskCode] = useState(!linkCode || wrongCode)
  const { me } = useMe()
  const config = useApi<AuthConfig>('/auth/config')
  const form = useForm({
    initial: { code: linkCode, name: '', email: '', password: '' }, schema: setupInput,
    save: async (data) => {
      try { enter(await request<Me>('POST', '/auth/setup', data)) } catch (e) {
        if (e instanceof ApiFailure && e.fields.code) setAskCode(true)
        throw e
      }
    },
  })

  if (me) return <Entering />
  if (!config.data) return config.error ? <LoadError error={config.error} retry={config.refetch} /> : <AuthLoading />
  if (!config.data.needsSetup) return <Navigate to={`/entrar${reason ? `?erro=${erro}` : ''}`} replace />

  const google = config.data.google && !inDesktop()
  const code = form.values.code.trim()
  return (
    <>
      <AuthHead title="Vamos criar a sua conta">É a primeira do aplicativo. Com ela você cuida de tudo e escolhe quem mais pode entrar.</AuthHead>
      {reason && !form.failure && <Notice tone="warn">{reason}</Notice>}
      <form className="auth-form" {...form.props}>
        {askCode && <Field label="Código do primeiro acesso" hint="Ele veio junto com o link que você recebeu." error={form.errors.code}>{(p) => <TextInput {...p} {...form.input('code')} autoComplete="off" autoCapitalize="none" spellCheck={false} />}</Field>}
        {google && <GoogleLink query={{ primeiro: code }} onClick={(e) => { if (!code) { e.preventDefault(); form.refuse({ code: 'Escreva o código do primeiro acesso.' }) } }}>Continuar com Google</GoogleLink>}
        {google && <Or>ou com e-mail e senha</Or>}
        <Field label="Seu nome" error={form.errors.name}>{(p) => <TextInput {...p} {...form.input('name')} autoComplete="name" maxLength={120} />}</Field>
        <Field label="E-mail" error={form.errors.email}>{(p) => <EmailInput {...p} {...form.input('email')} />}</Field>
        <Field label="Crie uma senha" hint="Pelo menos 8 letras ou números." error={form.errors.password}>{(p) => <PasswordInput {...p} {...form.input('password')} autoComplete="new-password" />}</Field>
        {form.failure && <Notice tone="bad">{form.failure}</Notice>}
        <Button type="submit" size="lg" block variant={google ? 'secondary' : 'primary'} busy={form.busy}>Criar minha conta</Button>
      </form>
    </>
  )
}
