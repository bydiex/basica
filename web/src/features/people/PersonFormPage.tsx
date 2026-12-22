import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import type { In, updatePersonInput } from '@shared/schemas'
import type { Person, PersonDetail } from '@shared/types'
import { useApi, useSave } from '@/api/client'
import { Button, Confirm, Notice, PageHeader, Section, toast, toastError } from '@/ui'
import { firstName, products } from './lib'
import { Pending } from './parts'
import { PersonForm } from './PersonForm'

export function PersonNewPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const archive = useSave<Person, number>('POST', (id) => `/people/${id}/archive`, () => undefined)
  return (
    <div className="page page-narrow pe">
      <PageHeader title="Nova pessoa" back="/pessoas" backLabel="Pessoas">Alguém que vai vender seus produtos.</PageHeader>
      <PersonForm startName={params.get('nome') ?? ''} submitLabel="Cadastrar pessoa" onDone={(p) => {
        toast(`${p.name} foi para a sua lista.`, {
          action: { label: 'Desfazer', run: () => void archive.mutateAsync(p.id).then(() => toast(`Cadastro de ${p.name} desfeito.`), toastError) },
        })
        navigate(`/pessoas/${p.id}`, { replace: true })
      }} />
    </div>
  )
}

export function PersonEditPage() {
  const { id = '' } = useParams()
  const { data, error, refetch } = useApi<PersonDetail>(`/people/${id}`)
  if (!data) return <Pending error={error} retry={refetch} back={`/pessoas/${id}`} backLabel="Voltar" />
  return <EditPerson key={data.id} person={data} />
}

function EditPerson({ person }: { person: PersonDetail }) {
  const navigate = useNavigate()
  const [before] = useState(person)
  const home = `/pessoas/${person.id}`
  const revert = useSave<Person, In<typeof updatePersonInput>>('PATCH', `/people/${person.id}`)
  return (
    <div className="page page-narrow pe">
      <PageHeader title={`Dados de ${firstName(before.name)}`} back={home} backLabel="Voltar" />
      <PersonForm person={person} submitLabel="Salvar mudanças" onDone={() => {
        const { name, phone, city, note, commissionBp } = before
        toast('Mudanças salvas.', { action: { label: 'Desfazer', run: () => void revert.mutateAsync({ name, phone, city, note, commissionBp }).then(() => toast('Tudo voltou a ser como antes.'), toastError) } })
        navigate(home, { replace: true })
      }} />
      {!person.archived && <ArchivePerson person={person} />}
    </div>
  )
}

function ArchivePerson({ person }: { person: PersonDetail }) {
  const navigate = useNavigate()
  const [asking, setAsking] = useState(false)
  const archive = useSave<Person>('POST', `/people/${person.id}/archive`)
  const restore = useSave<Person>('POST', `/people/${person.id}/restore`)
  const who = firstName(person.name)
  const run = async () => {
    try { await archive.mutateAsync() } catch { return }
    toast(`${person.name} foi para os arquivados.`, {
      action: { label: 'Desfazer', run: () => void restore.mutateAsync().then(() => toast(`${person.name} voltou para a lista.`), toastError) },
    })
    navigate('/pessoas')
  }
  const reason = person.itemsOut > 0
    ? <>{who} ainda está com {products(person.itemsOut)}. <Link to={`/pessoas/${person.id}/acerto`}>Faça o acerto</Link> antes de arquivar.</>
    : person.balanceCents !== 0
      ? <>A conta de {who} ainda não está zerada. <Link to={`/pessoas/${person.id}`}>Veja o que falta</Link> antes de arquivar.</>
      : null
  return (
    <Section title={`${who} não vende mais para você?`}>
      <p className="muted">{reason ?? 'Arquivar tira a pessoa das listas. A história continua guardada, e dá para trazer de volta quando quiser.'}</p>
      {!reason && <div><Button variant="secondary" onClick={() => setAsking(true)}>Arquivar {who}</Button></div>}
      <Confirm open={asking} onClose={() => { setAsking(false); archive.reset() }} onConfirm={() => void run()} busy={archive.isPending} title={`Arquivar ${who}?`} action="Arquivar">
        <p>{person.name} sai das suas listas. Você encontra de novo em Pessoas, no fim da página, em “Ver pessoas arquivadas”.</p>
        {archive.error && <Notice tone="bad">{archive.error.message}</Notice>}
      </Confirm>
    </Section>
  )
}
