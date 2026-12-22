import { SearchX, UserPlus, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { formatMoney, plural } from '@shared/money'
import type { Person, PersonListItem } from '@shared/types'
import { useApi, useSave } from '@/api/client'
import { Avatar, Button, Empty, LinkButton, LoadError, LoadingList, PageHeader, SearchInput, Section, toast, toastError } from '@/ui'
import { settleLabel } from './draft'
import { balanceWords, byUrgency, products, searchPeople } from './lib'
import { capital, Due } from './parts'

export default function PeoplePage() {
  const { data: people, error, refetch } = useApi<PersonListItem[]>('/people?status=active')
  const [query, setQuery] = useState('')

  if (!people)
    return <div className="page pe"><PageHeader title="Quem está com seus produtos" />{error ? <LoadError error={error} retry={refetch} /> : <LoadingList />}</div>

  if (people.length === 0)
    return (
      <div className="page pe">
        <PageHeader title="Quem está com seus produtos" />
        <Empty icon={Users} title="Cadastre quem vende para você" action={<LinkButton size="lg" to="/pessoas/nova"><UserPlus aria-hidden />Cadastrar a primeira pessoa</LinkButton>}>
          Depois é só entregar os produtos. Aqui você vê o que está com cada pessoa, o dia do acerto e quanto falta receber.
        </Empty>
        <Archived />
      </div>
    )

  const found = searchPeople(people, query)
  const holders = found.filter((p) => p.itemsOut > 0).sort(byUrgency)
  const others = found.filter((p) => p.itemsOut === 0).sort((a, b) => b.balanceCents - a.balanceCents)
  const typed = query.trim()

  return (
    <div className="page pe">
      <PageHeader title="Quem está com seus produtos"
        actions={<><LinkButton variant="secondary" to="/pessoas/nova"><UserPlus aria-hidden />Nova pessoa</LinkButton><LinkButton to="/entregar">Entregar produtos</LinkButton></>}>
        <Summary people={people} />
      </PageHeader>
      <SearchInput label="Buscar pessoa" value={query} onChange={setQuery} autoComplete="off" />

      {found.length === 0 && (
        <Empty icon={SearchX} title={`Ninguém com “${typed}”`} action={<LinkButton to={`/pessoas/nova?nome=${encodeURIComponent(typed)}`}>Cadastrar {typed}</LinkButton>}>
          Confira a escrita ou cadastre agora.
        </Empty>
      )}
      {holders.length > 0 && (
        <ul className="list pe-people" aria-label="Pessoas com produtos">{holders.map((p) => <PersonRow key={p.id} person={p} />)}</ul>
      )}
      {others.length > 0 && (
        <Section title={holders.length > 0 || typed ? 'Sem produtos agora' : 'Ninguém está com produtos agora'}>
          <ul className="list pe-people">{others.map((p) => <PersonRow key={p.id} person={p} />)}</ul>
        </Section>
      )}
      {!typed && <Archived />}
    </div>
  )
}

function Summary({ people }: { people: PersonListItem[] }) {
  const holders = people.filter((p) => p.itemsOut > 0)
  const items = holders.reduce((n, p) => n + p.itemsOut, 0)
  const value = holders.reduce((n, p) => n + p.valueOutCents, 0)
  const owed = people.reduce((n, p) => n + Math.max(0, p.balanceCents), 0)
  return (
    <>
      {items > 0 ? `${products(items)} com ${plural(holders.length, 'pessoa', 'pessoas')}, ${formatMoney(value)} no preço de venda.` : 'Todos os seus produtos estão em casa.'}
      {owed > 0 && ` Falta receber ${formatMoney(owed)}.`}
    </>
  )
}

function PersonRow({ person: p }: { person: PersonListItem }) {
  const holds = p.itemsOut > 0
  return (
    <li className="pe-person" data-idle={!holds || undefined}>
      <Avatar id={p.id} name={p.name} size={52} />
      <div className="pe-person-who">
        <Link className="pe-person-link" to={`/pessoas/${p.id}`}>{p.name}</Link>
        {holds ? <Due nextDueOn={p.nextDueOn} overdue={p.overdue} /> : p.city && <span className="item-sub">{p.city}</span>}
      </div>
      <div className="pe-person-facts">
        {holds && <span><strong className="pe-ink-out">{products(p.itemsOut)}</strong><span className="item-sub">{formatMoney(p.valueOutCents)}</span></span>}
        {(holds || p.balanceCents !== 0) && <span className={p.balanceCents > 0 ? 'pe-owes' : 'item-sub'}>{capital(balanceWords(p.balanceCents))}</span>}
      </div>
      {holds
        ? <LinkButton variant="secondary" to={`/pessoas/${p.id}/acerto`} aria-label={`${settleLabel(p.id)} com ${p.name}`}>{settleLabel(p.id)}</LinkButton>
        : <LinkButton variant="quiet" to={`/entregar?pessoa=${p.id}`} aria-label={`Entregar produtos para ${p.name}`}>Entregar</LinkButton>}
    </li>
  )
}

function Archived() {
  const [open, setOpen] = useState(false)
  const { data, error, refetch } = useApi<PersonListItem[]>(open ? '/people?status=archived' : null)
  const restore = useSave<Person, PersonListItem>('POST', (p) => `/people/${p.id}/restore`, () => undefined)
  const bringBack = (p: PersonListItem) => restore.mutateAsync(p).then(() => toast(`${p.name} voltou para a lista.`), toastError)
  return (
    <div className="stack gap-2">
      <button type="button" className="pe-textbtn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Esconder pessoas arquivadas' : 'Ver pessoas arquivadas'}</button>
      {open && (data
        ? data.length === 0
          ? <p className="muted">Ninguém foi arquivado.</p>
          : (
            <ul className="list" aria-label="Pessoas arquivadas">
              {data.map((p) => (
                <li className="pe-line" key={p.id}>
                  <Avatar id={p.id} name={p.name} size={44} />
                  <Link className="grow pe-plain" to={`/pessoas/${p.id}`}>{p.name}</Link>
                  <Button variant="secondary" busy={restore.isPending && restore.variables?.id === p.id} aria-label={`Trazer ${p.name} de volta`}
                    onClick={() => void bringBack(p)}>Trazer de volta</Button>
                </li>
              ))}
            </ul>
          )
        : error ? <LoadError error={error} retry={refetch} /> : <LoadingList rows={2} />)}
    </div>
  )
}
