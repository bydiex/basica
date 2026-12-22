import { useState } from 'react'
import { formatDayLong, relativeDay, today } from '@shared/dates'
import { inviteInput, type In } from '@shared/schemas'
import type { CreatedInvite, CreatedPasswordLink, PendingInvite, Role, Team, TeamMember } from '@shared/types'
import { useApi, useSave } from '@/api/client'
import { useCurrent } from '@/api/session'
import { useForm } from '@/features/auth/useForm'
import { Avatar, Badge, Button, Confirm, Field, LoadError, LoadingList, Notice, PageHeader, Section, TextInput, toast, toastError } from '@/ui'
import { ShareLink } from './ShareLink'
import './settings.css'

const roles: Record<Role, { name: string; can: string }> = {
  owner: { name: 'Responsável', can: 'pode tudo' },
  member: { name: 'Ajudante', can: 'não mexe em ajustes nem em quem tem acesso' },
}
const dayOf = (instant: string) => today(new Date(instant))

/** Pergunta antes de mudar o acesso de alguém. */
interface Ask { title: string; text: string; action: string; danger?: boolean; done: string; run: () => Promise<unknown> }

export default function TeamPage() {
  const { user, settings } = useCurrent()
  const owner = user.role === 'owner'
  const team = useApi<Team>('/team')
  const change = useSave<TeamMember, { id: number; active?: boolean; role?: Role }>('PATCH', (v) => `/team/${v.id}`, ({ active, role }) => ({ active, role }))
  const revoke = useSave<unknown, number>('DELETE', (id) => `/team/invites/${id}`, () => undefined)
  const newLink = useSave<CreatedPasswordLink, number>('POST', (id) => `/team/${id}/password-link`, () => undefined)
  const [link, setLink] = useState<{ memberId: number; url: string } | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)

  const apply = async ({ run, done }: Pick<Ask, 'run' | 'done'>) => {
    try { await run(); toast(done) } catch (e) { toastError(e) } finally { setAsk(null) }
  }
  const createLink = async (memberId: number) => {
    try { setLink({ memberId, ...await newLink.mutateAsync(memberId) }) } catch (e) { toastError(e) }
  }
  const askRemove = ({ id, name }: TeamMember) => setAsk({
    title: `Tirar o acesso de ${name}?`, action: 'Tirar acesso', danger: true, done: `${name} não entra mais no aplicativo.`,
    text: `${name} sai do aplicativo na hora. O que já foi registrado continua guardado, e você pode devolver o acesso depois.`,
    run: async () => { await change.mutateAsync({ id, active: false }); setLink(null) },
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
                        ? (
                          <>
                            <Button variant="quiet" busy={newLink.isPending && newLink.variables === m.id} onClick={() => createLink(m.id)}>Criar nova senha</Button>
                            <Button variant="quiet" onClick={() => askRole(m)}>Deixar como {m.role === 'member' ? 'responsável' : 'ajudante'}</Button>
                            <Button variant="quiet" onClick={() => askRemove(m)}>Tirar acesso</Button>
                          </>
                        )
                        : <Button variant="quiet" busy={change.isPending && change.variables?.id === m.id} onClick={() => apply({ run: () => change.mutateAsync({ id: m.id, active: true }), done: `${m.name} já pode entrar de novo.` })}>Devolver acesso</Button>}
                    </div>
                  )}
                  {m.active && link?.memberId === m.id && (
                    <div className="settings-member-link">
                      <ShareLink title={`Link de senha nova para ${m.name}`} label="Link de senha nova" url={link.url} done="Pronto" onDone={() => setLink(null)}
                        message={`Oi, ${m.name}! Para criar uma senha nova no aplicativo ${settings.storeName}, abra este link: ${link.url}`}>
                        Envie para {m.name}. O link serve uma vez só, vale por 24 horas e substitui qualquer outro que você já tenha criado.
                      </ShareLink>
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
  if (created) return (
    <ShareLink title={`O convite de ${created.name} está pronto`} label="Link do convite" url={created.url} done="Convidar outra pessoa" onDone={() => setCreated(null)}
      message={`Oi, ${created.name}! Convidei você para usar o aplicativo ${settings.storeName}. Abra este link para entrar: ${created.url}`}>
      Envie o link para {created.name}. Ele serve uma vez só e vale até {formatDayLong(dayOf(created.expiresAt))}.
    </ShareLink>
  )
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
