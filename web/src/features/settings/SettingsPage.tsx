import { ChevronRight, DatabaseBackup, MonitorDown, UserRound, UsersRound } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatPercent, plural } from '@shared/money'
import type { Settings } from '@shared/types'
import { useSave } from '@/api/client'
import { useCurrent } from '@/api/session'
import { inDesktop } from '@/features/auth/desktop'
import { useForm } from '@/features/auth/useForm'
import { Button, Field, Item, Notice, PageHeader, Section, TextInput, toast } from '@/ui'
import { businessForm, toText } from './business'
import { SignOutButton } from './SignOutButton'
import './settings.css'

export default function SettingsPage() {
  const { user, settings } = useCurrent()
  const owner = user.role === 'owner'
  return (
    <div className="page page-narrow">
      <PageHeader title="Ajustes" />
      <Section title={owner ? 'Seu negócio' : 'O negócio'}>{owner ? <BusinessForm settings={settings} /> : <BusinessValues settings={settings} />}</Section>
      <Section title="Acesso">
        <ul className="list">
          <Item to="/ajustes/pessoas-com-acesso" lead={<Mark><UsersRound /></Mark>} title="Pessoas com acesso" sub={owner ? 'Veja quem entra no aplicativo e convide mais gente' : 'Veja quem entra no aplicativo'} end={<ChevronRight aria-hidden />} />
          <Item to="/ajustes/conta" lead={<Mark><UserRound /></Mark>} title="Minha conta" sub="Seu nome, sua senha e o Google" end={<ChevronRight aria-hidden />} />
        </ul>
      </Section>
      {!inDesktop() && (
        <Section title="Aplicativo no computador">
          <p>Fica com ícone próprio no Windows e mostra as mesmas informações daqui. Na primeira vez que você abrir, o Windows mostra um aviso: clique em “Mais informações” e depois em “Executar assim mesmo”.</p>
          <div><a className="btn btn-secondary" href="/baixar/Basica-Instalador.exe" download><MonitorDown aria-hidden />Instalar no computador</a></div>
        </Section>
      )}
      {owner && (
        <Section title="Cópia das suas informações">
          <p>Baixa um arquivo com produtos, pessoas, entregas e vendas. Guarde em um lugar seguro, como um pen drive.</p>
          <div><a className="btn btn-secondary" href="/api/backup" download><DatabaseBackup aria-hidden />Guardar uma cópia</a></div>
        </Section>
      )}
      <Section title="Sair do aplicativo">
        <p>Para voltar, você entra de novo com o Google ou com a sua senha.</p>
        <div><SignOutButton /></div>
      </Section>
    </div>
  )
}

const Mark = ({ children }: { children: ReactNode }) => <span className="settings-mark" aria-hidden>{children}</span>
const Unit = ({ children, unit }: { children: ReactNode; unit: string }) => <div className="settings-unit">{children}<span aria-hidden>{unit}</span></div>

function BusinessForm({ settings }: { settings: Settings }) {
  const patch = useSave<Settings, Partial<Settings>>('PATCH', '/settings')
  const saved = toText(settings)
  const form = useForm({
    initial: saved, schema: businessForm,
    save: async (data) => { const now = await patch.mutateAsync(data); toast('Ajustes salvos.'); return toText(now) },
  })
  const changed = JSON.stringify(form.values) !== JSON.stringify(saved)
  return (
    <form className="settings-form" {...form.props}>
      <Field label="Nome do negócio" hint="Aparece no alto do aplicativo e nos convites." error={form.errors.storeName}>
        {(p) => <TextInput {...p} {...form.input('storeName')} autoComplete="organization" maxLength={120} />}
      </Field>
      <Field label="Comissão padrão" hint="A parte da pessoa em cada venda. Dá para mudar no cadastro de cada uma." error={form.errors.defaultCommissionBp}>
        {(p) => <Unit unit="% da venda"><TextInput {...p} {...form.input('defaultCommissionBp')} inputMode="decimal" autoComplete="off" maxLength={6} /></Unit>}
      </Field>
      <Field label="Prazo até o acerto" hint="Quando você entrega produtos, a data do acerto já vem preenchida com esse prazo." error={form.errors.defaultDueDays}>
        {(p) => <Unit unit="dias"><TextInput {...p} {...form.input('defaultDueDays')} inputMode="numeric" autoComplete="off" maxLength={3} /></Unit>}
      </Field>
      <Field label="Avisar que o produto está acabando quando sobrar" hint="Vale para os próximos produtos que você cadastrar. Com zero, não avisa." error={form.errors.defaultMinStock}>
        {(p) => <Unit unit="em casa"><TextInput {...p} {...form.input('defaultMinStock')} inputMode="numeric" autoComplete="off" maxLength={5} /></Unit>}
      </Field>
      {form.failure && <Notice tone="bad">{form.failure}</Notice>}
      <div><Button type="submit" busy={form.busy} disabled={!changed}>Salvar ajustes</Button></div>
    </form>
  )
}

function BusinessValues({ settings }: { settings: Settings }) {
  const values = [
    ['Nome do negócio', settings.storeName],
    ['Comissão padrão', `${formatPercent(settings.defaultCommissionBp)} da venda`],
    ['Prazo até o acerto', plural(settings.defaultDueDays, 'dia', 'dias')],
    ['Aviso de produto acabando', settings.defaultMinStock ? `Quando sobrar ${settings.defaultMinStock} em casa` : 'Desligado'],
  ]
  return (
    <>
      <dl className="settings-values">{values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p className="muted">Só quem é responsável pelo negócio pode mudar.</p>
    </>
  )
}
