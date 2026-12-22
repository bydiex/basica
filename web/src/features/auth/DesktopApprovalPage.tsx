import { Navigate, useSearchParams } from 'react-router'
import { useApi, useSave } from '@/api/client'
import { useMe } from '@/api/session'
import { Avatar, Button, LoadError, Notice } from '@/ui'
import { AuthHead, AuthLoading, Code } from './parts'

export default function DesktopApprovalPage() {
  const [params] = useSearchParams()
  const ticket = params.get('ticket') ?? ''
  const path = `/auth/desktop/${encodeURIComponent(ticket)}`
  const { me, error, retry } = useMe()
  const asked = useApi<{ code: string }>(me && ticket ? path : null)
  const approve = useSave<{ ok: true }>('POST', `${path}/approve`)

  if (approve.isSuccess) return <AuthHead title="Pronto! Pode voltar para o aplicativo." focus>Ele já está abrindo com a sua conta. Você pode fechar esta página.</AuthHead>
  if (!ticket || asked.error?.status === 410 || approve.error?.status === 410)
    return <AuthHead title="Este pedido venceu" focus>Volte para o aplicativo do computador e aperte de novo em “Entrar com Google pelo navegador”.</AuthHead>
  if (me === null) return <Navigate to={`/entrar?voltar=${encodeURIComponent(`/entrar-no-aplicativo?ticket=${encodeURIComponent(ticket)}`)}`} replace />
  if (!me || !asked.data) {
    const failed = asked.error ?? error
    return failed ? <LoadError error={failed} retry={() => { void (me ? asked.refetch() : retry()) }} /> : <AuthLoading />
  }
  return (
    <>
      <AuthHead title="Entrar no aplicativo">Confira se é o mesmo código que aparece no aplicativo.</AuthHead>
      <Code value={asked.data.code} />
      <div className="row gap-2">
        <Avatar id={me.user.id} name={me.user.name} url={me.user.avatarUrl} size={44} />
        <p className="grow stack"><span>Você vai entrar como <strong>{me.user.name}</strong></span><span className="small muted auth-wrap">{me.user.email}</span></p>
      </div>
      {approve.error && <Notice tone="bad">{approve.error.message}</Notice>}
      <Button size="lg" block busy={approve.isPending} onClick={() => approve.mutate()}>É o mesmo, entrar no aplicativo</Button>
      <Notice tone="warn">O código é diferente, ou você não pediu para entrar no aplicativo? Então feche esta página.</Notice>
    </>
  )
}
