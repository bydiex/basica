import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { CalendarDays, Plus, Receipt, ShoppingBag } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { startOfMonth, today } from '@shared/dates'
import { formatMoney } from '@shared/money'
import type { Sale, SalesPage as Page } from '@shared/types'
import { request, useApi } from '@/api/client'
import { dayTitle } from '@/features/products/days'
import { useUrlFilters } from '@/features/products/useUrlFilters'
import { Avatar, Badge, Button, Chips, Empty, Field, LinkButton, LoadError, LoadingList, Money, Notice, PageHeader, Rolling, Skeleton, Stat, TextInput } from '@/ui'
import { asPeriod, DEFAULT_PERIOD, PERIODS, periodRange, type Period } from './period'
import { SaleDialog } from './SaleDialog'
import './sales.css'

const OWN = 'minhas'

export default function SalesPage() {
  const { params, set } = useUrlFilters()
  const [openKey, setOpenKey] = useState<string | null>(null)
  const period = asPeriod(params.get('periodo'))
  const personId = params.get('pessoa') ?? ''
  const productId = params.get('produto') ?? ''
  const range = periodRange(period, params.get('de'), params.get('ate'))
  const backwards = Boolean(range.from && range.to && range.from > range.to)

  const people = useChoices('/people', personId)
  const products = useChoices('/products', productId)

  const filters = new URLSearchParams({ ...range, ...(personId === OWN ? { source: 'direta' } : personId && { personId }), ...(productId && { productId }) }).toString()
  const { data, error, refetch, isPlaceholderData, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError } = useInfiniteQuery({
    queryKey: ['/sales', filters],
    queryFn: ({ pageParam }) => request<Page>('GET', `/sales?${filters}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: '', getNextPageParam: (last) => last.nextCursor, enabled: !backwards, placeholderData: keepPreviousData,
  })
  const sales = data?.pages.flatMap((p) => p.sales) ?? []
  const totals = data?.pages[0]?.totals
  const open = sales.find((s) => s.key === openKey)
  const narrowed = Boolean(personId || productId)
  const everything = { periodo: 'tudo', de: null, ate: null, pessoa: null, produto: null }

  const choosePeriod = (next: Period) => set({
    periodo: next === DEFAULT_PERIOD ? null : next,
    de: next === 'datas' ? startOfMonth(today()) : null, ate: next === 'datas' ? today() : null,
  })

  return (
    <div className="page">
      <PageHeader title="Vendas" actions={<LinkButton to="/vender"><Plus aria-hidden />Vendi um produto</LinkButton>}>O que as pessoas venderam e o que você vendeu.</PageHeader>

      <div className="stack gap-2">
        <div className="sale-periods"><Chips label="Período" value={period} onChange={choosePeriod} options={PERIODS} /></div>
        <div className="sale-filters">
          {period === 'datas' && (
            <>
              <Field label="De">{(p) => <TextInput {...p} type="date" max={today()} value={params.get('de') ?? ''} onChange={(e) => set({ de: e.target.value })} />}</Field>
              <Field label="Até" error={backwards ? 'Precisa ser depois do começo.' : undefined}>{(p) => <TextInput {...p} type="date" max={today()} value={params.get('ate') ?? ''} onChange={(e) => set({ ate: e.target.value })} />}</Field>
            </>
          )}
          <select className="input" aria-label="Quem vendeu" value={personId} onChange={(e) => set({ pessoa: e.target.value })}>
            <option value="">Todas as pessoas</option>
            <option value={OWN}>Só vendas minhas</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="input" aria-label="Produto" value={productId} onChange={(e) => set({ produto: e.target.value })}>
            <option value="">Todos os produtos</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {narrowed && <Button variant="quiet" onClick={() => set({ pessoa: null, produto: null })}>Limpar filtros</Button>}
        </div>
      </div>

      {backwards ? <Notice tone="warn">O começo precisa vir antes do fim. Troque uma das datas.</Notice>
        : !data ? (error ? <LoadError error={error} retry={refetch} /> : <><Skeleton height={96} /><LoadingList rows={6} /></>)
          : sales.length === 0 ? (
            period === 'tudo' && !narrowed
              ? <Empty icon={Receipt} title="Nenhuma venda ainda" action={<LinkButton to="/vender">Vendi um produto</LinkButton>}>As vendas aparecem aqui quando você faz um acerto com alguém ou anota uma venda sua.</Empty>
              : <Empty icon={CalendarDays} title={narrowed ? 'Nenhuma venda com estes filtros' : 'Nenhuma venda neste período'} action={<Button variant="secondary" onClick={() => set(everything)}>Ver todas as vendas</Button>}>Escolha outro período{narrowed ? ', outra pessoa ou outro produto' : ''}.</Empty>
          ) : (
            <div className="sale-results" aria-busy={isPlaceholderData || undefined}>
              {totals && (
                <div className="stats">
                  <Stat label="Produtos vendidos" value={<Rolling value={totals.qty} format={(n) => n.toLocaleString('pt-BR')} />} />
                  <Stat label="Total das vendas" value={<Money cents={totals.totalCents} animate />} />
                  <Stat label="Você recebe" value={<Money cents={totals.netCents} animate />} sub="Já sem a comissão" />
                </div>
              )}
              {byDay(sales).map(([day, ofDay]) => (
                <section key={day} className="sale-day">
                  <h2>{dayTitle(day)}</h2>
                  <ul className="list">{ofDay.map((s) => <Row key={s.key} sale={s} onOpen={() => setOpenKey(s.key)} />)}</ul>
                </section>
              ))}
              {isFetchNextPageError && <Notice tone="bad">Não deu para carregar mais vendas. {error?.message}</Notice>}
              {hasNextPage && <div><Button variant="secondary" busy={isFetchingNextPage} onClick={() => void fetchNextPage()}>{isFetchNextPageError ? 'Tentar de novo' : 'Ver mais'}</Button></div>}
            </div>
          )}
      {open && <SaleDialog sale={open} partial={Boolean(productId)} onClose={() => setOpenKey(null)} />}
    </div>
  )
}

/** Opções do filtro. Quem está arquivado só entra quando o endereço já aponta para ele. */
function useChoices(path: '/people' | '/products', selected: string) {
  type Choice = { id: number; name: string }
  const { data: active } = useApi<Choice[]>(`${path}?status=active`)
  const missing = active !== undefined && Number(selected) > 0 && !active.some((c) => c.id === Number(selected))
  const { data: archived } = useApi<Choice[]>(missing ? `${path}?status=archived` : null)
  return [...(active ?? []), ...(missing ? archived?.filter((c) => c.id === Number(selected)) ?? [] : [])]
}

function byDay(sales: Sale[]) {
  const days = new Map<string, Sale[]>()
  for (const s of sales) days.set(s.soldOn, [...(days.get(s.soldOn) ?? []), s])
  return [...days]
}

function Row({ sale, onOpen }: { sale: Sale; onOpen: () => void }) {
  const className = `item sale-row${sale.canceled ? ' sale-undone' : ''}`
  const inner = (
    <>
      <span className="sale-row-lead">{sale.person ? <Avatar id={sale.person.id} name={sale.person.name} /> : <span className="sale-own" aria-hidden><ShoppingBag size={22} /></span>}</span>
      <span className="sale-row-who"><span className="item-title">{sale.person?.name ?? (sale.customerName ? `Venda minha para ${sale.customerName}` : 'Venda minha')}</span>{sale.canceled && <Badge>Desfeita</Badge>}</span>
      <span className="sale-row-total num">{formatMoney(sale.totalCents)}</span>
      <span className="sale-row-items item-sub">{sale.items.map((i) => `${i.qty} ${i.product.name}`).join(', ')}</span>
      {sale.commissionCents > 0 && <span className="sale-row-net num">Você recebe {formatMoney(sale.netCents)}</span>}
    </>
  )
  return <li>{sale.source === 'acerto' ? <Link className={className} to={`/acertos/${sale.refId}`}>{inner}</Link> : <button type="button" className={className} onClick={onOpen}>{inner}</button>}</li>
}
