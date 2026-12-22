import { useState } from 'react'
import { useParams } from 'react-router'
import { newPasswordInput } from '@shared/schemas'
import type { Me, PasswordLinkInfo } from '@shared/types'
import { request, useApi } from '@/api/client'
import { Button, Field, LinkButton, LoadError, Notice } from '@/ui'
import { AuthHead, AuthLoading, enter, Entering, PasswordInput } from './parts'
import { useForm } from './useForm'

export default function NewPasswordPage() {
  const { token = '' } = useParams()
  const path = `/auth/password-link/${encodeURIComponent(token)}`
  const link = useApi<PasswordLinkInfo>(path, { staleTime: Infinity })
  const [saved, setSaved] = useState(false)
  const form = useForm({
    initial: { password: '' }, schema: newPasswordInput,
    save: async (data) => { const me = await request<Me>('POST', path, data); setSaved(true); enter(me) },
  })

  if (saved) return <Entering />
  if (link.error?.status === 410) return (
    <>
      <AuthHead title="Este link não vale mais">Ele venceu, já foi usado ou foi trocado por outro. Peça um link novo para quem é responsável pelo negócio.</AuthHead>
      <LinkButton to="/entrar" variant="secondary" size="lg" block>Ir para a tela de entrar</LinkButton>
    </>
  )
  if (!link.data) return link.error ? <LoadError error={link.error} retry={link.refetch} /> : <AuthLoading />
  return (
    <>
      <AuthHead title={`Oi, ${link.data.name}!`}>Crie uma senha nova e você já entra no aplicativo.</AuthHead>
      <form className="auth-form" {...form.props}>
        <Field label="Senha nova" hint="Pelo menos 8 letras ou números." error={form.errors.password}>{(p) => <PasswordInput {...p} {...form.input('password')} autoComplete="new-password" />}</Field>
        {form.failure && <Notice tone="bad">{form.failure}</Notice>}
        <Button type="submit" size="lg" block busy={form.busy}>Salvar senha e entrar</Button>
        <p className="small muted">Se a sua conta estiver aberta em outro aparelho, lá vai ser preciso entrar de novo.</p>
      </form>
    </>
  )
}
