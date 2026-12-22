import { useIsMutating } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { memo, useCallback, useDeferredValue, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router'
import { formatMoney, plural } from '@shared/money'
import type { Product } from '@shared/types'
import { Button, Empty, IconButton, LinkButton, LoadError, LoadingList, SearchInput, Stepper, Thumb } from '@/ui'
import { InHome } from './Counts'
import { useProducts } from './data'
import './products.css'
import { byCode, searchProducts } from './search'

export interface Picked { product: Product; qty: number }

/** Poucas linhas de cada vez: leve com 300 produtos e não empurra para longe o que vem depois. */
const FIRST = 10
const MORE = 50

export function ProductPicker({ picked, onChange, limitToStock, emptyHint, renderExtra }: { picked: Picked[]; onChange: (next: Picked[]) => void; limitToStock: boolean; emptyHint?: ReactNode; renderExtra?: (p: Picked) => ReactNode }) {
  const { data: live, error, refetch } = useProducts()
  // Enquanto salva, o estoque novo chega antes da troca de tela. Congelar evita um "só há 0 em casa" de relance.
  const saving = useIsMutating() > 0
  const [frozen, setFrozen] = useState(live)
  if (!saving && frozen !== live) setFrozen(live)
  const products = saving ? frozen : live
  const [query, setQuery] = useState('')
  const [spoken, setSpoken] = useState('')
  const [shown, setShown] = useState(FIRST)
  const list = useRef<HTMLUListElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const search = useDeferredValue(query)
  const latest = useRef({ picked, onChange })
  const anchor = useRef<{ row: HTMLElement; top: number } | null>(null)

  useLayoutEffect(() => { latest.current = { picked, onChange } })

  // A linha tocada fica parada debaixo do dedo enquanto a lista de escolhidos cresce em cima dela.
  useLayoutEffect(() => {
    const a = anchor.current
    anchor.current = null
    if (a?.row.isConnected) window.scrollBy(0, a.row.getBoundingClientRect().top - a.top)
  }, [picked])

  const add = useCallback((product: Product, row?: HTMLElement) => {
    const { picked: now, onChange: change } = latest.current
    const qty = (now.find((p) => p.product.id === product.id)?.qty ?? 0) + 1
    if (limitToStock && qty > product.stock) return
    if (row) anchor.current = { row, top: row.getBoundingClientRect().top }
    change(qty === 1 ? [...now, { product, qty }] : now.map((p) => (p.product.id === product.id ? { ...p, qty } : p)))
    setSpoken(`${product.name}: ${plural(qty, 'escolhido', 'escolhidos')}`)
  }, [limitToStock])

  if (!products) return error ? <LoadError error={error} retry={refetch} /> : <LoadingList rows={6} />

  if (products.length === 0)
    return (
      <Empty title="Você ainda não cadastrou nenhum produto" action={<LinkButton to="/produtos/novo">Cadastrar produto</LinkButton>}>
        {emptyHint ?? 'Cadastre o primeiro e ele aparece aqui para escolher.'}
      </Empty>
    )

  const available = limitToStock ? products.filter((p) => p.stock > 0) : products
  if (available.length === 0 && picked.length === 0)
    return (
      <Empty title="Nenhum produto em casa agora" action={<LinkButton to="/chegou">Chegou produto</LinkButton>}>
        {emptyHint ?? 'Quando chegar produto, registre a chegada e ele aparece aqui.'}
      </Empty>
    )

  const qtyOf = new Map(picked.map((p) => [p.product.id, p.qty]))
  const found = searchProducts(available, search)
  const missing = limitToStock ? products.filter((p) => p.stock <= 0) : []
  const missingFound = search.trim() ? searchProducts(missing, search) : []
  const options = [...found, ...missingFound]

  const changeQuery = (text: string) => { setQuery(text); setShown(FIRST) }
  const pickTyped = () => {
    const matches = query.trim() ? searchProducts(available, query) : []
    const only = byCode(available, query) ?? (matches.length === 1 ? matches[0] : undefined)
    if (!only) return
    add(only)
    changeQuery('')
  }
  /** Quem usa teclado continua de onde estava, na linha vizinha. */
  const remove = (gone: Picked, button: HTMLElement) => {
    const row = button.closest('li')
    const next = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector<HTMLElement>('.icon-btn')
    ;(next ?? root.current)?.focus({ preventScroll: true })
    onChange(picked.filter((p) => p !== gone))
  }
  const showMore = () => {
    flushSync(() => setShown(shown + MORE))
    list.current?.children[shown]?.querySelector('button')?.focus({ preventScroll: true })
  }

  return (
    <div className="prod-picker" ref={root} tabIndex={-1}>
      {picked.length > 0 && (
        <section className="stack gap-1" aria-label="Produtos escolhidos">
          <h2>{plural(picked.length, 'produto escolhido', 'produtos escolhidos')}</h2>
          <ul className="list prod-picked">
            {picked.map((p) => {
              const fresh = products.find((x) => x.id === p.product.id) ?? p.product
              const max = limitToStock ? Math.max(1, fresh.stock) : undefined
              return (
                <li key={p.product.id}>
                  <Thumb url={fresh.photoUrl} name={fresh.name} size={48} />
                  <div className="prod-picked-name">
                    <span className="item-title">{fresh.name}</span>
                    <StockHint stock={fresh.stock} qty={p.qty} limit={limitToStock} />
                  </div>
                  <IconButton label={`Tirar ${fresh.name}`} onClick={(e) => remove(p, e.currentTarget)}><X size={22} /></IconButton>
                  <div className="prod-picked-controls">
                    <Stepper label={`quantidade de ${fresh.name}`} value={p.qty} min={1} max={max} onChange={(qty) => onChange(picked.map((x) => (x === p ? { ...x, qty } : x)))} />
                    {renderExtra?.(p)}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <div className="prod-picker-search">
        <SearchInput label="Buscar produto" value={query} onChange={changeQuery} autoComplete="off" enterKeyHint="search"
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); pickTyped() } }} />
      </div>

      {options.length > 0 ? (
        <ul className="list" aria-label="Produtos para escolher" ref={list}>
          {options.slice(0, shown).map((p) => {
            const qty = qtyOf.get(p.id) ?? 0
            return <Option key={p.id} product={p} qty={qty} full={limitToStock && qty >= p.stock} onAdd={add} />
          })}
        </ul>
      ) : search.trim() ? (
        <p role="status">Nenhum produto com “{search.trim()}”. Confira a escrita ou <Link to="/produtos/novo">cadastre um novo</Link>.</p>
      ) : null}
      {options.length > shown && (
        <div className="row gap-2 wrap"><Button variant="secondary" onClick={showMore}>Ver mais produtos</Button><span className="small muted">Mostrando {shown} de {options.length}</span></div>
      )}

      {missing.length > 0 && !search.trim() && (
        <p className="small muted">{missing.length === 1 ? '1 produto não aparece' : `${missing.length} produtos não aparecem`} porque não há nenhum em casa.</p>
      )}
      <span className="sr" role="status">{spoken}</span>
    </div>
  )
}

function StockHint({ stock, qty, limit }: { stock: number; qty: number; limit: boolean }) {
  if (limit && qty > stock) return <span className="field-error" role="alert">{stock > 0 ? `Só há ${stock} em casa.` : 'Não há mais nenhum em casa.'}</span>
  return limit && qty === stock ? <span className="prod-home">Tudo que há em casa</span> : <InHome n={stock} />
}

const Option = memo(function Option({ product, qty, full, onAdd }: { product: Product; qty: number; full: boolean; onAdd: (p: Product, row?: HTMLElement) => void }) {
  return (
    <li>
      <button type="button" className="item prod-option" aria-disabled={full || undefined} onClick={(e) => { if (!full) onAdd(product, e.currentTarget) }}>
        <Thumb url={product.photoUrl} name={product.name} />
        <span className="grow stack">
          <span className="item-title">{product.name}</span>
          <span className="item-sub">{product.brand ? `${product.brand} · ` : ''}{formatMoney(product.priceCents)}</span>
          <InHome n={product.stock} />
        </span>
        {qty > 0 ? <span className="prod-count">{qty}<span className="sr"> escolhidos</span></span> : !full && <Plus className="prod-plus" size={24} aria-hidden />}
      </button>
    </li>
  )
})
