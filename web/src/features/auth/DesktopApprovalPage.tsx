import { Navigate, useSearchParams } from 'react-router'
import { desktopCodeInput, type In } from '@shared/schemas'
import { useApi, useSave } from '@/api/client'
import { useMe } from '@/api/session'
import { Avatar, Button, Field, LoadError, Notice, TextInput } from '@/ui'
import { AuthHead, AuthLoading } from './parts'
import { useForm } from './useForm'

export default function DesktopApprovalPage() {
  const [params] = useSearchParams()
  const ticket = params.get('ticket') ?? ''
  const path = `/auth/desktop/${encodeURIComponent(ticket)}`
  const { me, error, retry } = useMe()
  const asked = useApi<{ ok: true }>(me && ticket ? path : null)
  const approve = useSave<{ ok: true }, In<typeof desktopCodeInput>>('POST', `${path}/approve`)
  const form = useForm({
    initial: { code: '' }, schema: desktopCodeInput, save: async (data) => { await approve.mutateAsync(data) },
  })

  if (approve.isSuccess) return <AuthHead title="Pronto! Pode voltar para o aplicativo." focus>Ele já está abrindo com a sua conta. Você pode fechar esta página.</AuthHead>
  const refused = approve.error ?? asked.error
  if (!ticket || refused?.status === 410)
    return <AuthHead title="Este pedido não vale mais" focus>Volte para o aplicativo do computador e aperte de novo em “Entrar com Google pelo navegador”.</AuthHead>
  if (refused?.code === 'other_place')
    return <AuthHead title="Abra no computador do aplicativo" focus>Esta página só funciona no mesmo computador em que o aplicativo está aberto. Se não foi você que abriu o aplicativo, feche esta página.</AuthHead>
  if (me === null) return <Navigate to={`/entrar?voltar=${encodeURIComponent(`/entrar-no-aplicativo?ticket=${encodeURIComponent(ticket)}`)}`} replace />
  if (!me || !asked.data) {
    const failed = asked.error ?? error
    return failed ? <LoadError error={failed} retry={() => { void (me ? asked.refetch() : retry()) }} /> : <AuthLoading />
  }
  return (
    <>
      <AuthHead title="Entrar no aplicativo">Digite aqui os 4 números que aparecem no aplicativo do computador.</AuthHead>
      <Notice tone="warn">Só digite se foi você que abriu o aplicativo. Se outra pessoa mandou este link ou os números, feche esta página.</Notice>
      <form className="auth-form" {...form.props}>
        <Field label="Os 4 números" error={form.errors.code}>
          {(p) => <TextInput {...p} className="auth-digits" name="code" inputMode="numeric" autoComplete="off" value={form.values.code}
            onChange={(e) => form.set('code', e.target.value.replace(/\D/g, '').slice(0, 4))} />}
        </Field>
        <div className="row gap-2">
          <Avatar id={me.user.id} name={me.user.name} url={me.user.avatarUrl} size={44} />
          <p className="grow stack"><span>Você vai entrar como <strong>{me.user.name}</strong></span><span className="small muted auth-wrap">{me.user.email}</span></p>
        </div>
        {form.failure && <Notice tone="bad">{form.failure}</Notice>}
        <Button type="submit" size="lg" block busy={form.busy}>Entrar no aplicativo</Button>
      </form>
    </>
  )
}
