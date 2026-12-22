import { Archive, PackagePlus, Plus, SearchX } from 'lucide-react'
import { memo, useDeferredValue, useEffect, useMemo } from 'react'
import { Link, useLocation } from 'react-router'
import { formatMoney, plural } from '@shared/money'
import { fold } from '@shared/text'
import type { Product } from '@shared/types'
import { useApi } from '@/api/client'
import { Button, Chips, Empty, LinkButton, LoadError, LoadingList, PageHeader, SearchInput, Thumb } from '@/ui'
import { InHome, LowBadge, WithPeople } from './Counts'
import { lastList, PRODUCTS, usedValues } from './data'
import './products.css'
import { searchProducts } from './search'
import { useUrlFilters, useUrlText } from './useUrlFilters'

export default function ProductsPage() {
  const { params, set } = useUrlFilters()
  const [text, setText] = useUrlText('busca')
  const { search: address } = useLocation()
  const query = useDeferredValue(text)
  const archived = params.get('arquivados') === '1'
  const category = params.get('categoria') ?? ''
  const low = params.get('acabando') === '1'
  const { data: products, error, refetch } = useApi<Product[]>(archived ? '/products?status=archived' : PRODUCTS)

  useEffect(() => { lastList.url = `/produtos${address}` }, [address])

  const categories = useMemo(() => usedValues(products ?? [], 'category').sort((a, b) => a.localeCompare(b, 'pt-BR')), [products])
  const lowCount = useMemo(() => (products ?? []).filter((p) => p.low).length, [products])
  const shown = useMemo(() => searchProducts(products ?? [], query)
    .filter((p) => (!category || fold(p.category ?? '') === fold(category)) && (!low || p.low)), [products, query, category, low])

  const filtering = Boolean(query.trim() || category || low)
  const clear = () => { setText(''); set({ busca: null, categoria: null, acabando: null }) }

  const header = archived
    ? <PageHeader title="Produtos arquivados" back="/produtos" backLabel="Produtos">{products ? plural(products.length, 'produto arquivado', 'produtos arquivados') : '\u00a0'}</PageHeader>
    : (
      <PageHeader title="Produtos" actions={products?.length ? <><LinkButton variant="secondary" to="/chegou"><PackagePlus aria-hidden />Chegou produto</LinkButton><LinkButton to="/produtos/novo"><Plus aria-hidden />Cadastrar produto</LinkButton></> : undefined}>
        {products ? plural(products.length, 'produto', 'produtos') : '\u00a0'}
      </PageHeader>
    )
  const archivedLink = !archived && <Link className="prod-archived-link" to="/produtos?arquivados=1"><Archive size={18} aria-hidden />Ver produtos arquivados</Link>

  if (!products) return <div className="page">{header}{error ? <LoadError error={error} retry={refetch} /> : <LoadingList rows={7} />}</div>
  if (products.length === 0)
    return (
      <div className="page">
        {header}
        {archived
          ? <Empty icon={Archive} title="Nenhum produto arquivado">Quando você parar de vender um produto, pode guardar ele aqui.</Empty>
          : <Empty title="Cadastre o seu primeiro produto" action={<LinkButton size="lg" to="/produtos/novo"><Plus aria-hidden />Cadastrar produto</LinkButton>}>Basta o nome e o preço. Com uma foto fica mais fácil de achar depois.</Empty>}
        {archivedLink}
      </div>
    )

  return (
    <div className="page">
      {header}
      <div className="stack gap-2">
        <SearchInput label="Buscar por nome, marca ou código" value={text} onChange={setText} autoComplete="off" />
        {(categories.length > 0 || lowCount > 0 || low) && (
          <div className="prod-filters">
            {(lowCount > 0 || low) && <button type="button" className="chip" aria-pressed={low} onClick={() => set({ acabando: low ? null : '1' })}>Acabando ({lowCount})</button>}
            {categories.length > 0 && <Chips label="Categoria" value={category} onChange={(v) => set({ categoria: v })} options={[{ value: '', label: 'Todas' }, ...categories.map((c) => ({ value: c, label: c }))]} />}
          </div>
        )}
        <div className="prod-found" role="status">
          {filtering && <><span className="small muted">{shown.length} de {plural(products.length, 'produto', 'produtos')}</span><Button variant="quiet" onClick={clear}>Limpar filtros</Button></>}
        </div>
      </div>
      {shown.length > 0
        ? <ul className="list prod-list">{shown.map((p) => <Row key={p.id} product={p} />)}</ul>
        : <Empty icon={SearchX} title={low && !query.trim() && !category ? 'Nada acabando agora' : 'Nenhum produto encontrado'} action={<Button variant="secondary" onClick={clear}>Ver todos os produtos</Button>}>{query.trim() ? `Não achei nada com “${query.trim()}”. Confira a escrita.` : 'Nenhum produto combina com estes filtros.'}</Empty>}
      {archivedLink}
    </div>
  )
}

const Row = memo(function Row({ product: p }: { product: Product }) {
  return (
    <li>
      <Link className="item prod-row" to={`/produtos/${p.id}`}>
        <Thumb url={p.photoUrl} name={p.name} size={64} />
        <span className="prod-row-name">
          <span className="item-title">{p.name}</span>
          {(p.brand || p.category) && <span className="item-sub">{[p.brand, p.category].filter(Boolean).join(' · ')}</span>}
          <LowBadge product={p} />
        </span>
        <span className="prod-row-price num">{formatMoney(p.priceCents)}</span>
        <span className="prod-row-where"><InHome n={p.stock} /><WithPeople n={p.out} /></span>
      </Link>
    </li>
  )
})
