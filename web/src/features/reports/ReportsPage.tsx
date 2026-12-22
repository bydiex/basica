import { keepPreviousData } from '@tanstack/react-query'
import { ChartColumn, Download, Printer } from 'lucide-react'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { formatDay, today } from '@shared/dates'
import { formatMoney, plural } from '@shared/money'
import type { Report } from '@shared/types'
import { useApi } from '@/api/client'
import { useCurrent } from '@/api/session'
import { Avatar, Button, Chips, Empty, Field, LinkButton, LoadError, PageHeader, Section, Skeleton, TextInput, Thumb } from '@/ui'
import { bucketLong, comparedToBefore, headline, presets, rangeOf, rangeProblem, readPeriod, reais, writePeriod, type Range } from './period'
import './reports.css'

const SalesChart = lazy(() => import('./SalesChart'))
const products = (n: number) => plural(n, 'produto', 'produtos')

function DateRange({ range, onChange }: { range: Range; onChange: (range: Range) => void }) {
  const [draft, setDraft] = useState(range)
  const problem = rangeProblem(draft)
  const change = (part: Partial<Range>) => {
    const next = { ...draft, ...part }
    setDraft(next)
    if (!rangeProblem(next)) onChange(next)
  }
  return (
    <div className="rep-dates">
      <Field label="Do dia">{(p) => <TextInput {...p} type="date" max={today()} value={draft.from} onChange={(e) => change({ from: e.target.value })} />}</Field>
      <Field label="Até o dia">{(p) => <TextInput {...p} type="date" max={today()} value={draft.to} onChange={(e) => change({ to: e.target.value })} />}</Field>
      <p className="field-error rep-dates-problem" role="status">{problem}</p>
    </div>
  )
}

/** A conta inteira, na ordem em que o dinheiro se divide. */
function Ledger({ totals, receivedCents }: Pick<Report, 'totals' | 'receivedCents'>) {
  const lines: { label: string; cents: number; minus?: boolean; strong?: boolean; note?: string }[] = [
    { label: 'Vendido', cents: totals.revenueCents },
    { label: 'Comissão das pessoas', cents: totals.commissionCents, minus: true },
    { label: 'Você recebe', cents: totals.netCents, strong: true },
    { label: 'Custo dos produtos', cents: totals.costCents, minus: true },
    { label: 'Lucro', cents: totals.profitCents, strong: true, note: totals.costCents === 0 ? 'Coloque o custo nos produtos para ver o lucro certo.' : undefined },
  ]
  return (
    <div className="stack gap-2">
      <dl className="rep-ledger">
        {lines.map((l) => (
          <div key={l.label} data-strong={l.strong || undefined}>
            <dt>{l.label}</dt>
            <dd className="num">{l.minus && l.cents > 0 && <><span aria-hidden>− </span><span className="sr">menos </span></>}{formatMoney(l.cents)}</dd>
            {l.note && <dd className="rep-ledger-note">{l.note}</dd>}
          </div>
        ))}
      </dl>
      <p className="small muted">{receivedCents > 0 ? <>Neste período as pessoas pagaram <strong className="num">{formatMoney(receivedCents)}</strong> a você.</> : 'Nenhum pagamento das pessoas neste período.'}</p>
    </div>
  )
}

function SeriesTable({ series, bucketBy }: Pick<Report, 'series' | 'bucketBy'>) {
  const sold = series.filter((s) => s.qty > 0)
  return (
    <details className="rep-table no-print">
      <summary>Ver em tabela</summary>
      <div className="rep-table-scroll">
        <table>
          <caption className="small muted">{sold.length < series.length ? `${bucketBy === 'day' ? 'Dia' : 'Mês'} que não aparece não teve venda.` : 'Vendas do período.'}</caption>
          <thead><tr><th scope="col">{bucketBy === 'day' ? 'Dia' : 'Mês'}</th><th scope="col">Produtos</th><th scope="col">Vendido</th><th scope="col">Você recebe</th></tr></thead>
          <tbody>
            {sold.map((s) => <tr key={s.bucket}><th scope="row">{bucketLong(s.bucket, bucketBy)}</th><td>{s.qty}</td><td>{formatMoney(s.revenueCents)}</td><td>{formatMoney(s.netCents)}</td></tr>)}
          </tbody>
        </table>
      </div>
    </details>
  )
}

function SalesOverTime({ series, bucketBy }: Pick<Report, 'series' | 'bucketBy'>) {
  const best = series.reduce((a, b) => (b.revenueCents > a.revenueCents ? b : a))
  return (
    <figure className="rep-chart" aria-label={`Vendas por ${bucketBy === 'day' ? 'dia' : 'mês'}`}>
      <figcaption>{bucketBy === 'day' ? 'Melhor dia' : 'Melhor mês'}: <strong>{bucketLong(best.bucket, bucketBy)}</strong>, com {reais(best.revenueCents)}</figcaption>
      <Suspense fallback={<Skeleton height={280} />}><SalesChart series={series} bucketBy={bucketBy} /></Suspense>
      <SeriesTable series={series} bucketBy={bucketBy} />
    </figure>
  )
}

interface BarRow { key: string | number; to?: string; lead?: ReactNode; title: string; sub: string; cents: number }
const FIRST_SHOWN = 6

function Bars({ rows, many }: { rows: BarRow[]; many: string }) {
  const [all, setAll] = useState(false)
  const max = Math.max(...rows.map((r) => r.cents), 1)
  const hidden = rows.length - FIRST_SHOWN
  return (
    <>
      <ul className="rep-bars">
        {(all ? rows : rows.slice(0, FIRST_SHOWN)).map((r) => {
          const inner = (
            <>
              {r.lead}
              <span className="rep-bar-body">
                <span className="rep-bar-line"><span className="item-title rep-name">{r.title}</span><strong className="num">{formatMoney(r.cents)}</strong></span>
                <span className="rep-bar-track" aria-hidden><i style={{ width: `${(Math.max(r.cents, 0) / max) * 100}%` }} /></span>
                <span className="item-sub">{r.sub}</span>
              </span>
            </>
          )
          return <li key={r.key}>{r.to ? <Link className="item" to={r.to}>{inner}</Link> : <div className="item">{inner}</div>}</li>
        })}
      </ul>
      {hidden > 0 && <Button variant="quiet" className="rep-more no-print" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Mostrar menos' : `Mostrar mais ${hidden} ${many}`}</Button>}
    </>
  )
}

function Rankings({ report }: { report: Report }) {
  const { totals, directSales } = report
  const byProduct = report.products.map((p): BarRow => ({
    key: p.product.id, to: `/produtos/${p.product.id}`, lead: <Thumb url={p.product.photoUrl} name={p.product.name} size={48} />, title: p.product.name,
    sub: `${plural(p.qty, 'vendido', 'vendidos')}, lucro de ${formatMoney(p.profitCents)}`, cents: p.revenueCents,
  }))
  const byPerson = report.people.map((p): BarRow => ({
    key: p.person.id, to: `/pessoas/${p.person.id}`, lead: <Avatar id={p.person.id} name={p.person.name} />, title: p.person.name,
    sub: `${products(p.qty)}, comissão de ${formatMoney(p.commissionCents)}`, cents: p.revenueCents,
  }))
  const byCategory = report.categories.map((c): BarRow => ({
    key: c.category, title: c.category, sub: `${products(c.qty)}, ${Math.round((c.revenueCents / Math.max(totals.revenueCents, 1)) * 100)}% do que você vendeu`, cents: c.revenueCents,
  }))
  const uncategorized = report.categories.length === 1 && report.categories[0]?.category === 'Sem categoria'
  return (
    <>
      <div className="rep-pair">
        <Section title="Produtos que mais vendem"><Bars rows={byProduct} many="produtos" /></Section>
        <Section title="Pessoas que mais vendem">
          {byPerson.length > 0 ? <Bars rows={byPerson} many="pessoas" /> : <p className="muted">Neste período só você vendeu. Entregue produtos para alguém e as vendas da pessoa aparecem aqui.</p>}
          {directSales.qty > 0 && <p className="rep-direct">Você vendeu direto {products(directSales.qty)}: <strong className="num">{formatMoney(directSales.revenueCents)}</strong></p>}
        </Section>
      </div>
      <div className="rep-pair">
        <Section title="Vendas por categoria">
          {uncategorized
            ? <p className="muted">Seus produtos ainda não têm categoria. Abra um produto, toque em editar e escreva, por exemplo, Perfume ou Maquiagem.</p>
            : <Bars rows={byCategory} many="categorias" />}
        </Section>
        <Idle idle={report.idle} />
      </div>
    </>
  )
}

type IdleProduct = Report['idle'][number]
function advice({ stock, out, daysIdle }: IdleProduct) {
  if (stock === 0) return 'Combine o acerto e ofereça para outra pessoa vender.'
  if (out > 0) return 'Tente com outra pessoa ou por um preço menor.'
  return daysIdle >= 180 ? 'Baixe o preço ou junte em um kit com o que mais vende.' : 'Está só em casa. Entregue para alguém oferecer.'
}
const whereIs = ({ stock, out }: IdleProduct) =>
  [stock > 0 && `${stock} em casa`, out > 0 && `${out} com as pessoas`].filter(Boolean).join(' e ')

function Idle({ idle }: Pick<Report, 'idle'>) {
  const [all, setAll] = useState(false)
  const hidden = idle.length - FIRST_SHOWN
  return (
    <Section title="Produtos parados">
      {idle.length === 0 ? <p className="muted">Nenhum. Tudo o que você tem vendeu ou chegou nos últimos 60 dias.</p> : (
        <>
          <p className="muted">Sem vender há 60 dias ou mais, contando até hoje.</p>
          <ul className="list rep-idles">
            {(all ? idle : idle.slice(0, FIRST_SHOWN)).map((i) => (
              <li key={i.product.id} className="rep-idle">
                <Thumb url={i.product.photoUrl} name={i.product.name} />
                <div className="rep-idle-body">
                  <Link className="item-title rep-name rep-idle-name" to={`/produtos/${i.product.id}`}>{i.product.name}</Link>
                  <span className="item-sub">Sem vender há {i.daysIdle} dias. {whereIs(i)}{i.costCents > 0 && `, ${formatMoney(i.costCents)} de custo parado`}.</span>
                  <span>{advice(i)}</span>
                </div>
                {i.stock > 0
                  ? <LinkButton variant="secondary" className="no-print" to={`/entregar?produto=${i.product.id}`}>Entregar</LinkButton>
                  : <LinkButton variant="secondary" className="no-print" to={`/produtos/${i.product.id}`}>Ver com quem está</LinkButton>}
              </li>
            ))}
          </ul>
          {hidden > 0 && <Button variant="quiet" className="rep-more no-print" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Mostrar menos' : `Mostrar mais ${plural(hidden, 'produto', 'produtos')}`}</Button>}
        </>
      )}
    </Section>
  )
}

function Results({ report }: { report: Report }) {
  const compared = comparedToBefore(report)
  const sold = report.totals.qty > 0
  return (
    <>
      <div className="rep-headline" aria-live="polite">
        <p className="rep-sentence">{headline(report)}</p>
        {compared && <p className="muted">{compared}</p>}
      </div>
      {sold ? (
        <>
          <div className="rep-main">
            <SalesOverTime series={report.series} bucketBy={report.bucketBy} />
            <Ledger totals={report.totals} receivedCents={report.receivedCents} />
          </div>
          <Rankings report={report} />
        </>
      ) : (
        <Empty icon={ChartColumn} title="Sem vendas neste período" action={<LinkButton variant="secondary" to="/vender">Registrar uma venda</LinkButton>}>
          As vendas entram aqui quando você faz um acerto ou registra uma venda sua. Você também pode escolher outro período.
        </Empty>
      )}
      {!sold && <Idle idle={report.idle} />}
    </>
  )
}

const Loading = () => (
  <div className="stack gap-4" role="status" aria-label="Carregando">
    <Skeleton height={34} width="min(100%, 560px)" />
    <div className="rep-main"><Skeleton height={280} /><Skeleton height={240} /></div>
    <Skeleton height={200} />
  </div>
)

export default function ReportsPage() {
  const { settings } = useCurrent()
  const [params, setParams] = useSearchParams()
  const { preset, from, to } = readPeriod(params)
  const period = `from=${from}&to=${to}`
  const { data: report, error, refetch, isPlaceholderData } = useApi<Report>(`/reports?${period}`, { placeholderData: keepPreviousData })
  const shown: Range = report ? { from: report.from, to: report.to } : { from, to }

  return (
    <div className="page rep-page">
      <div className="rep-letterhead">
        <strong>{settings.storeName}</strong>
        <span>Relatório de vendas de {formatDay(shown.from)} a {formatDay(shown.to)}</span>
        <span>Impresso em {formatDay(today())}</span>
      </div>
      <PageHeader title="Relatórios" actions={<>
        <a className="btn btn-secondary" href={`/api/reports/export?${period}`} download><Download aria-hidden /> Baixar planilha</a>
        <Button variant="secondary" onClick={() => print()}><Printer aria-hidden /> Imprimir</Button>
      </>} />
      <div className="stack gap-3 no-print">
        <Chips label="Período" value={preset} options={presets}
          onChange={(next) => setParams(writePeriod(next, next === 'datas' ? shown : rangeOf(next)), { replace: true, preventScrollReset: true })} />
        {preset === 'datas' && <DateRange range={{ from, to }} onChange={(range) => setParams(writePeriod('datas', range), { replace: true, preventScrollReset: true })} />}
      </div>
      {!report ? error ? <LoadError error={error} retry={refetch} /> : <Loading /> : (
        <div className="rep-results" aria-busy={isPlaceholderData || undefined}><Results report={report} /></div>
      )}
    </div>
  )
}
