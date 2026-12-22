import { useSearchParams } from 'react-router'
import { z } from 'zod'
import { changePasswordInput, profileInput, type In } from '@shared/schemas'
import type { AuthConfig, Me, User } from '@shared/types'
import { useApi, useSave } from '@/api/client'
import { useCurrent } from '@/api/session'
import { inDesktop } from '@/features/auth/desktop'
import { PasswordInput } from '@/features/auth/parts'
import { useForm } from '@/features/auth/useForm'
import { Avatar, Badge, Button, Field, Notice, PageHeader, Section, TextInput, toast } from '@/ui'
import { SignOutButton } from './SignOutButton'
import './settings.css'

export default function AccountPage() {
  const { user } = useCurrent()
  return (
    <div className="page page-narrow">
      <PageHeader title="Minha conta" back="/ajustes" backLabel="Ajustes" />
      <Section>
        <div className="row gap-2">
          <Avatar id={user.id} name={user.name} url={user.avatarUrl} size={56} />
          <p className="grow stack"><strong className="settings-wrap">{user.name}</strong><span className="muted settings-wrap">{user.email}</span></p>
        </div>
        <NameForm user={user} />
      </Section>
      <Section title={user.hasPassword ? 'Trocar a senha' : 'Criar uma senha'}><PasswordForm key={String(user.hasPassword)} user={user} /></Section>
      <Section title="Google"><Google user={user} /></Section>
      <Section title="Sair do aplicativo"><div><SignOutButton /></div></Section>
    </div>
  )
}

function NameForm({ user }: { user: User }) {
  const patch = useSave<Me, In<typeof profileInput>>('PATCH', '/auth/me')
  const form = useForm({
    initial: { name: user.name }, schema: profileInput,
    save: async (data) => { const me = await patch.mutateAsync(data); toast('Nome salvo.'); return { name: me.user.name } },
  })
  return (
    <form className="settings-form" {...form.props}>
      <Field label="Seu nome" error={form.errors.name}>{(p) => <TextInput {...p} {...form.input('name')} autoComplete="name" maxLength={120} />}</Field>
      {form.failure && <Notice tone="bad">{form.failure}</Notice>}
      <div><Button type="submit" busy={form.busy} disabled={form.values.name === user.name}>Salvar nome</Button></div>
    </form>
  )
}

type PasswordInputs = In<typeof changePasswordInput>
const withCurrent = changePasswordInput.extend({ current: z.string().min(1, 'Escreva a senha que você usa hoje.').max(200) })

function PasswordForm({ user }: { user: User }) {
  const change = useSave<{ ok: true }, PasswordInputs>('POST', '/auth/password')
  const schema: z.ZodType<PasswordInputs> = user.hasPassword ? withCurrent : changePasswordInput
  const form = useForm({
    initial: { current: '', next: '' }, schema,
    save: async (data) => {
      await change.mutateAsync(data)
      toast(user.hasPassword ? 'Senha trocada.' : 'Senha criada. Agora você também entra com e-mail e senha.')
      return { current: '', next: '' }
    },
  })
  return (
    <form className="settings-form" {...form.props}>
      {!user.hasPassword && <p>Hoje você entra só com o Google. Com uma senha, você também entra usando o seu e-mail.</p>}
      <input type="text" name="username" autoComplete="username" value={user.email} readOnly hidden />
      {user.hasPassword && <Field label="Senha de hoje" error={form.errors.current}>{(p) => <PasswordInput {...p} {...form.input('current')} autoComplete="current-password" />}</Field>}
      <Field label="Senha nova" hint="Pelo menos 8 letras ou números." error={form.errors.next}>{(p) => <PasswordInput {...p} {...form.input('next')} autoComplete="new-password" />}</Field>
      {form.failure && <Notice tone="bad">{form.failure}</Notice>}
      {user.hasPassword && <p className="small muted">Quem estiver com a sua conta aberta em outro aparelho vai precisar entrar de novo.</p>}
      <div><Button type="submit" variant="secondary" busy={form.busy}>{user.hasPassword ? 'Trocar senha' : 'Criar senha'}</Button></div>
    </form>
  )
}

function Google({ user }: { user: User }) {
  const [params] = useSearchParams()
  const config = useApi<AuthConfig>('/auth/config')
  if (user.hasGoogle) return <><div><Badge tone="ok">Ligado</Badge></div><p>Você pode entrar com o Google usando <span className="settings-wrap">{user.email}</span>.</p></>
  const canLink = config.data?.google && !inDesktop()
  return (
    <>
      {params.has('erro') && <Notice tone="warn">Não deu para ligar. Escolha no Google a conta <span className="settings-wrap">{user.email}</span>.</Notice>}
      <div><Badge>Não está ligado</Badge></div>
      {canLink && <><p>Com o Google ligado, você entra sem digitar a senha. Escolha a conta <span className="settings-wrap">{user.email}</span>.</p><div><a className="btn btn-secondary" href="/api/auth/google?voltar=/ajustes/conta">Ligar o Google</a></div></>}
      {config.data?.google && inDesktop() && <p>Para ligar, abra a Básica no navegador e entre com o Google usando <span className="settings-wrap">{user.email}</span>.</p>}
    </>
  )
}
