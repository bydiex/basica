import { Copy, MessageCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatDayLong, relativeDay, today } from '@shared/dates'
import { inviteInput, type In } from '@shared/schemas'
import type { CreatedInvite, PendingInvite, Role, Team, TeamMember } from '@shared/types'
import { useApi, useSave } from '@/api/client'
import { useCurrent } from '@/api/session'
import { useForm } from '@/features/auth/useForm'
import { Avatar, Badge, Button, Confirm, Field, LoadError, LoadingList, Notice, PageHeader, Section, TextInput, toast, toastError } from '@/ui'
import './settings.css'

const roles: Record<Role, { name: string; can: string }> = {
  owner: { name: 'Responsável', can: 'pode tudo' },
  member: { name: 'Ajudante', can: 'não mexe em ajustes nem em quem tem acesso' },
}
const dayOf = (instant: string) => today(new Date(instant))

/** Pergunta antes de mudar o acesso de alguém. */
interface Ask { title: string; text: string; action: string; danger?: boolean; done: string; run: () => Promise<unknown> }

export default function TeamPage() {
  const { user } = useCurrent()
  const owner = user.role === 'owner'
  const team = useApi<Team>('/team')
  const change = useSave<TeamMember, { id: number; active?: boolean; role?: Role }>('PATCH', (v) => `/team/${v.id}`, ({ active, role }) => ({ active, role }))
  const revoke = useSave<unknown, number>('DELETE', (id) => `/team/invites/${id}`, () => undefined)
  const [ask, setAsk] = useState<Ask | null>(null)

  const apply = async ({ run, done }: Pick<Ask, 'run' | 'done'>) => {
    try { await run(); toast(done) } catch (e) { toastError(e) } finally { setAsk(null) }
  }
  const askRemove = ({ id, name }: TeamMember) => setAsk({
    title: `Tirar o acesso de ${name}?`, action: 'Tirar acesso', danger: true, done: `${name} não entra mais no aplicativo.`,
    text: `${name} sai do aplicativo na hora. O que já foi registrado continua guardado, e você pode devolver o acesso depois.`,
    run: () => change.mutateAsync({ id, active: false }),
  })
  const askRole = ({ id, name, role }: TeamMember) => setAsk(role === 'member'
    ? { title: `Deixar ${name} como responsável?`, action: 'Deixar como responsável', done: `${name} agora é responsável.`, text: `${name} vai poder tudo, até mudar os ajustes e escolher quem tem acesso.`, run: () => change.mutateAsync({ id, role: 'owner' }) }
    : { title: `Deixar ${name} como ajudante?`, action: 'Deixar como ajudante', done: `${name} agora é ajudante.`, text: `${name} continua usando o aplicativo, mas não mexe mais em ajustes nem em quem tem acesso.`, run: () => change.mutateAsync({ id, role: 'member' }) })
  const askRevoke = ({ id, name }: PendingInvite) => setAsk({
    title: `Desfazer o convite de ${name}?`, action: 'Desfazer convite', danger: true, done: 'Convite desfeito.',
    text: 'O link que você enviou para de funcionar.', run: () => revoke.mutateAsync(id),
  })

  return (
    <div className="page page-narrow">
      <PageHeader title="Pessoas com acesso" back="/ajustes" backLabel="Ajustes">Quem entra no aplicativo e vê as mesmas informações que você.</PageHeader>
      {team.data ? (
        <>
          <Section title="Quem entra">
            <ul className="list">
              {team.data.members.map((m) => (
                <li key={m.id} className="settings-member">
                  <Avatar id={m.id} name={m.name} url={m.avatarUrl} />
                  <div className="stack settings-wrap">
                    <span className="item-title">{m.name}{m.id === user.id && ' (você)'}</span>
                    {m.active && <span className="item-sub">{roles[m.role].name}, {roles[m.role].can}</span>}
                    <span className="item-sub">{m.email}</span>
                    {m.active
                      ? <span className="item-sub">{m.lastLoginAt ? `Última entrada: ${relativeDay(dayOf(m.lastLoginAt))}` : 'Ainda não entrou'}</span>
                      : <span className="settings-off"><Badge>Sem acesso</Badge></span>}
                  </div>
                  {owner && m.id !== user.id && (
                    <div className="settings-member-actions">
                      {m.active
                        ? <><Button variant="quiet" onClick={() => askRole(m)}>Deixar como {m.role === 'member' ? 'responsável' : 'ajudante'}</Button><Button variant="quiet" onClick={() => askRemove(m)}>Tirar acesso</Button></>
                        : <Button variant="quiet" busy={change.isPending && change.variables?.id === m.id} onClick={() => apply({ run: () => change.mutateAsync({ id: m.id, active: true }), done: `${m.name} já pode entrar de novo.` })}>Devolver acesso</Button>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {!owner && <p className="muted">Só quem é responsável pelo negócio convida ou tira o acesso de alguém.</p>}
          </Section>
          {owner && <Section title="Convidar alguém"><Invite /></Section>}
          {team.data.invites.length > 0 && (
            <Section title="Convites esperando resposta">
              <ul className="list">
                {team.data.invites.map((i) => (
                  <li key={i.id} className="settings-member">
                    <Avatar id={i.id} name={i.name} />
                    <div className="stack settings-wrap">
                      <span className="item-title">{i.name}</span>
                      <span className="item-sub">{roles[i.role].name}. O link vale até {formatDayLong(dayOf(i.expiresAt))}</span>
                    </div>
                    {owner && <div className="settings-member-actions"><Button variant="quiet" onClick={() => askRevoke(i)}>Desfazer convite</Button></div>}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </>
      ) : team.error ? <LoadError error={team.error} retry={team.refetch} /> : <LoadingList rows={3} />}
      <Confirm open={!!ask} onClose={() => setAsk(null)} onConfirm={() => { if (ask) void apply(ask) }} title={ask?.title ?? ''} action={ask?.action ?? ''} danger={ask?.danger} busy={change.isPending || revoke.isPending}>{ask?.text}</Confirm>
    </div>
  )
}

function Invite() {
  const { settings } = useCurrent()
  const [created, setCreated] = useState<CreatedInvite | null>(null)
  if (created) return <InviteReady invite={created} storeName={settings.storeName} again={() => setCreated(null)} />
  return <InviteForm onCreated={setCreated} />
}

function InviteForm({ onCreated }: { onCreated: (invite: CreatedInvite) => void }) {
  const create = useSave<CreatedInvite, In<typeof inviteInput>>('POST', '/team/invites')
  const form = useForm({
    initial: { name: '', role: 'member' as Role }, schema: inviteInput,
    save: async (data) => onCreated(await create.mutateAsync(data)),
  })
  return (
    <form className="settings-form" {...form.props}>
      <Field label="Nome da pessoa" error={form.errors.name}>{(p) => <TextInput {...p} {...form.input('name')} autoComplete="off" maxLength={120} />}</Field>
      <fieldset className="settings-roles">
        <legend>O que essa pessoa pode fazer?</legend>
        {(['member', 'owner'] as const).map((role) => (
          <label key={role}>
            <input type="radio" name="role" value={role} checked={form.values.role === role} onChange={() => form.set('role', role)} />
            <span><strong>{roles[role].name}</strong>, {roles[role].can}</span>
          </label>
        ))}
      </fieldset>
      {form.failure && <Notice tone="bad">{form.failure}</Notice>}
      <div><Button type="submit" busy={form.busy}>Criar convite</Button></div>
    </form>
  )
}

function InviteReady({ invite, storeName, again }: { invite: CreatedInvite; storeName: string; again: () => void }) {
  const title = useRef<HTMLHeadingElement>(null)
  const link = useRef<HTMLDivElement>(null)
  useEffect(() => title.current?.focus(), [])
  const message = `Oi, ${invite.name}! Convidei você para usar o aplicativo ${storeName}. Abra este link para entrar: ${invite.url}`
  const copy = async () => {
    try { await navigator.clipboard.writeText(invite.url); toast('Link copiado.') } catch {
      link.current?.querySelector('input')?.select()
      toast('Não deu para copiar sozinho. O link está marcado, é só copiar.', { tone: 'bad' })
    }
  }
  return (
    <div className="settings-form">
      <div className="stack gap-1">
        <h3 ref={title} tabIndex={-1}>O convite de {invite.name} está pronto</h3>
        <p>Envie o link para {invite.name}. Ele serve uma vez só e vale até {formatDayLong(dayOf(invite.expiresAt))}. Por segurança, ele só aparece agora.</p>
      </div>
      <div ref={link}><Field label="Link do convite">{(p) => <TextInput {...p} readOnly value={invite.url} onFocus={(e) => e.currentTarget.select()} />}</Field></div>
      <div className="settings-share">
        <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden />Enviar pelo WhatsApp</a>
        <Button variant="secondary" onClick={copy}><Copy aria-hidden />Copiar</Button>
        <Button variant="quiet" onClick={again}>Convidar outra pessoa</Button>
      </div>
    </div>
  )
}
