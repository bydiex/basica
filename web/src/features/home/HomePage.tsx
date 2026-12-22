import { ClipboardCheck, HandHelping, History, Package, PackagePlus, ShoppingBag, UserRound, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { Link } from 'react-router'
import { addDays, startOfMonth, today } from '@shared/dates'
import { plural } from '@shared/money'
import type { Activity, Home } from '@shared/types'
import { useApi } from '@/api/client'
import { useCurrent } from '@/api/session'
import { Avatar, Item, LoadError, Money, Notice, PageHeader, Section, Skeleton, Stat, Thumb } from '@/ui'
import { monthName } from '../reports/period'
import { FirstSteps } from './FirstSteps'
import './home.css'
import { ProductMap } from './ProductMap'
import { ago, comparedToLastMonth, firstName, fullToday, greeting, isStarting, lateWords, settlePath } from './words'

function Actions({ holders, lead }: { holders: Home['holders']; lead: boolean }) {
  const [only, another] = holders
  const actions: { to: string; icon: LucideIcon; label: string; text: string }[] = [
    { to: '/entregar', icon: HandHelping, label: 'Entregar produtos', text: 'Para alguém vender' },
    { to: settlePath(holders), icon: ClipboardCheck, label: 'Fazer acerto', text: only && !another ? `Com ${firstName(only.name)}` : 'Veja o que foi vendido' },
    { to: '/vender', icon: ShoppingBag, label: 'Vendi um produto', text: 'Você vendeu direto' },
    { to: '/chegou', icon: PackagePlus, label: 'Chegou produto', text: 'Entrou mais em casa' },
  ]
  return (
    <nav className="home-acts" aria-label="O que você quer fazer">
      {actions.map(({ to, icon: Icon, label, text }, i) => (
        <Link key={label} to={to} className={lead && i === 0 ? 'home-act home-act-lead' : 'home-act'}>
          <Icon aria-hidden /><span className="home-act-label">{label}</span><span className="home-act-text">{text}</span>
        </Link>
      ))}
    </nav>
  )
}

function MonthMoney({ month, lastMonth, toReceiveCents }: Pick<Home, 'month' | 'lastMonth' | 'toReceiveCents'>) {
  const thisMonth = startOfMonth(today())
  const compared = comparedToLastMonth(month.revenueCents, lastMonth.revenueCents, monthName(addDays(thisMonth, -1)))
  return (
    <Section title="Vendas e dinheiro" action={<Link className="home-link" to="/relatorios">Ver relatórios</Link>}>
      <div className="home-money">
        <Stat label={`Vendido em ${monthName(thisMonth)}`} value={<Money cents={month.revenueCents} animate />}
          sub={<>{month.qty === 0 ? 'Nenhuma venda ainda neste mês' : plural(month.qty, 'produto', 'produtos')}{compared && <span className="home-compared">{compared}</span>}</>} />
        <Stat label="Falta receber" value={<Money cents={toReceiveCents} animate />}
          sub={toReceiveCents > 0 ? 'Sua parte do que as pessoas já venderam e ainda não pagaram' : 'Ninguém está devendo para você'} />
      </div>
    </Section>
  )
}

const SHOWN = 4
const SeeAll = ({ total, to }: { total: number; to: string }) =>
  total > SHOWN ? <Link className="home-link" to={to}>Ver todos os {total}</Link> : null

function Pending({ overdue, lowStock }: Pick<Home, 'overdue' | 'lowStock'>) {
  if (!overdue.length && !lowStock.length)
    return <Notice tone="ok">Tudo em dia: nenhum acerto atrasado e nenhum produto acabando.</Notice>
  return (
    <div className="home-pair">
      {overdue.length > 0 && (
        <Section title="Acertos atrasados" action={<SeeAll total={overdue.length} to="/pessoas" />}>
          <ul className="list">
            {overdue.slice(0, SHOWN).map((o) => (
              <Item key={o.personId} to={`/pessoas/${o.personId}/acerto`} lead={<Avatar id={o.personId} name={o.name} />} title={<span className="home-name">{o.name}</span>}
                sub={<><span className="home-late">Atrasado {lateWords(o.dueOn)}</span> <span className="home-together">com {plural(o.qty, 'produto', 'produtos')}</span></>} end={<span className="home-go">Fazer acerto</span>} />
            ))}
          </ul>
        </Section>
      )}
      {lowStock.length > 0 && (
        <Section title="Acabando em casa" action={<SeeAll total={lowStock.length} to="/produtos" />}>
          <ul className="list">
            {lowStock.slice(0, SHOWN).map((p) => (
              <Item key={p.productId} to={`/produtos/${p.productId}`} lead={<Thumb url={p.photoUrl} name={p.name} />} title={<span className="home-name">{p.name}</span>}
                sub={`Aviso com ${p.minStock} ou menos`} end={<strong className={p.stock === 0 ? 'home-late' : 'home-few'}>{p.stock === 0 ? 'Acabou' : `Só ${p.stock}`}</strong>} />
            ))}
          </ul>
        </Section>
      )}
    </div>
  )
}

interface Place { icon: LucideIcon; to?: (id: number) => string }
const elsewhere: Place = { icon: History }
const places: Record<string, Place> = {
  delivery: { icon: HandHelping, to: (id) => `/entregas/${id}` },
  settlement: { icon: ClipboardCheck, to: (id) => `/acertos/${id}` },
  product: { icon: Package, to: (id) => `/produtos/${id}` },
  person: { icon: UserRound, to: (id) => `/pessoas/${id}` },
  direct_sale: { icon: ShoppingBag, to: () => '/vendas' },
}

function Recent({ recent, me }: { recent: Activity[]; me: string }) {
  return (
    <Section title="O que aconteceu por último">
      <ul className="list">
        {recent.map((a) => {
          const { icon: Icon, to } = places[a.refType ?? ''] ?? elsewhere
          const who = a.userName && a.userName !== me ? `${firstName(a.userName)}, ` : ''
          return (
            <Item key={a.id} to={a.refId !== null ? to?.(a.refId) : undefined} lead={<span className="home-event" aria-hidden><Icon /></span>}
              title={<span className="home-name">{a.summary}</span>} sub={<time dateTime={a.createdAt}>{who}{ago(a.createdAt)}</time>} />
          )
        })}
      </ul>
    </Section>
  )
}

const Loading = () => (
  <div className="stack gap-4" role="status" aria-label="Carregando">
    <div className="home-acts">{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={88} />)}</div>
    <div className="stack gap-3"><Skeleton width={240} height={26} /><Skeleton height={104} /></div>
    <div className="home-money"><Skeleton height={88} /><Skeleton height={88} /></div>
  </div>
)

export default function HomePage() {
  const { user } = useCurrent()
  const { data, error, refetch } = useApi<Home>('/home')
  useEffect(() => { document.title = 'Início | Básica' }, [])

  const starting = data && isStarting(data)
  const hasStock = data && data.stock.home + data.stock.out > 0
  const nothingYet = data && starting && !data.steps.hasProduct
  return (
    <div className="page">
      <PageHeader title={<>{greeting()}, {firstName(user.name)}</>}>{fullToday()}</PageHeader>
      {!data ? error ? <LoadError error={error} retry={refetch} /> : <Loading /> : (
        <>
          {starting && <FirstSteps steps={data.steps} stock={data.stock} holders={data.holders} />}
          {!nothingYet && <Actions holders={data.holders} lead={!starting} />}
          {(!starting || hasStock) && <ProductMap stock={data.stock} holders={data.holders} />}
          {!starting && <MonthMoney month={data.month} lastMonth={data.lastMonth} toReceiveCents={data.toReceiveCents} />}
          {!starting && (hasStock || data.lowStock.length > 0) && <Pending overdue={data.overdue} lowStock={data.lowStock} />}
          {data.recent.length > 0 && <Recent recent={data.recent} me={user.name} />}
        </>
      )}
    </div>
  )
}
