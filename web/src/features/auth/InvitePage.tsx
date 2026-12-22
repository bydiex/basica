import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { acceptInviteInput } from '@shared/schemas'
import type { AuthConfig, InviteInfo, Me } from '@shared/types'
import { queryClient, request, useApi } from '@/api/client'
import { useMe } from '@/api/session'
import { Button, Field, LinkButton, LoadError, Notice, TextInput, toastError } from '@/ui'
import { inDesktop } from './desktop'
import { googleReasons } from './googleReasons'
import { AuthHead, AuthLoading, EmailInput, enter, Entering, GoogleLink, Or, PasswordInput } from './parts'
import { useForm } from './useForm'

export default function InvitePage() {
  const { token = '' } = useParams()
  const path = `/auth/invite/${encodeURIComponent(token)}`
  const { me, error } = useMe()
  const invite = useApi<InviteInfo>(path, { staleTime: Infinity })
  const config = useApi<AuthConfig>('/auth/config')
  const [accepted, setAccepted] = useState(false)

  if (accepted) return <Entering />
  if (invite.error && [404, 410].includes(invite.error.status)) return <InviteGone />
  if (invite.error) return <LoadError error={invite.error} retry={invite.refetch} />
  if (!invite.data || config.isPending || (me === undefined && !error)) return <AuthLoading />
  if (me) return <AlreadyIn me={me} invite={invite.data} />
  return (
    <InviteForm invite={invite.data} token={token} google={!!config.data?.google && !inDesktop()}
      accept={async (data) => { const signedIn = await request<Me>('POST', path, data); setAccepted(true); enter(signedIn) }} />
  )
}

function InviteForm({ invite, token, google, accept }: { invite: InviteInfo; token: string; google: boolean; accept: (data: unknown) => Promise<void> }) {
  const [params] = useSearchParams()
  const reason = googleReasons.get(params.get('erro') ?? '')
  const form = useForm({ initial: { name: invite.name, email: '', password: '' }, schema: acceptInviteInput, save: accept })
  return (
    <>
      <AuthHead title={`Oi, ${invite.name}!`}><strong>{invite.invitedBy}</strong> chamou você para usar <strong>{invite.storeName}</strong>. Escolha como quer entrar.</AuthHead>
      {reason && !form.failure && <Notice tone="warn">{reason}</Notice>}
      {google && <GoogleLink query={{ convite: token }}>Continuar com Google</GoogleLink>}
      {google && <Or>ou com e-mail e senha</Or>}
      <form className="auth-form" {...form.props}>
        <Field label="Seu nome" error={form.errors.name}>{(p) => <TextInput {...p} {...form.input('name')} autoComplete="name" maxLength={120} />}</Field>
        <Field label="E-mail" error={form.errors.email}>{(p) => <EmailInput {...p} {...form.input('email')} />}</Field>
        <Field label="Crie uma senha" hint="Pelo menos 8 letras ou números." error={form.errors.password}>{(p) => <PasswordInput {...p} {...form.input('password')} autoComplete="new-password" />}</Field>
        {form.failure && <Notice tone="bad">{form.failure}</Notice>}
        <Button type="submit" size="lg" block variant={google ? 'secondary' : 'primary'} busy={form.busy}>Aceitar o convite</Button>
      </form>
    </>
  )
}

const InviteGone = () => (
  <>
    <AuthHead title="Este convite não vale mais">Ele venceu ou já foi usado. Peça um convite novo para quem chamou você.</AuthHead>
    <LinkButton to="/entrar" variant="secondary" size="lg" block>Já tenho conta, quero entrar</LinkButton>
  </>
)

function AlreadyIn({ me, invite }: { me: Me; invite: InviteInfo }) {
  const [busy, setBusy] = useState(false)
  const leave = async () => {
    setBusy(true)
    try { await request('POST', '/auth/logout'); queryClient.setQueryData(['/auth/me'], null) } catch (e) { toastError(e); setBusy(false) }
  }
  return (
    <>
      <AuthHead title={`Este convite é para ${invite.name}`}>Quem está usando o aplicativo aqui é <strong>{me.user.name}</strong>. Para usar o convite, saia primeiro.</AuthHead>
      <div className="auth-actions">
        <LinkButton to="/" size="lg" block>Continuar como {me.user.name}</LinkButton>
        <Button variant="secondary" size="lg" block busy={busy} onClick={leave}>Sair e usar o convite</Button>
      </div>
    </>
  )
}
