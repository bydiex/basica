import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { fold } from '@shared/text'
import type { Product } from '@shared/types'
import { useApi } from '@/api/client'
import type { Picked } from './ProductPicker'

export const PRODUCTS = '/products?status=active'
export const useProducts = () => useApi<Product[]>(PRODUCTS)

/** Última lista vista, com a busca e os filtros: é para lá que o "voltar" leva. */
export const lastList = { url: '/produtos' }

/** Escolha de produtos de uma tela, começando pelo produto de `?produto=`. */
export function usePicked(limitToStock: boolean) {
  const [params] = useSearchParams()
  const { data } = useProducts()
  const [picked, setPicked] = useState<Picked[] | null>(null)
  const [touched, setTouched] = useState(false)
  if (picked === null && data) {
    const first = data.find((p) => p.id === Number(params.get('produto')))
    setPicked(first && (!limitToStock || first.stock > 0) ? [{ product: first, qty: 1 }] : [])
  }
  return {
    picked: picked ?? [], touched: touched && Boolean(picked?.length),
    setPicked: (next: Picked[]) => { setPicked(next); setTouched(true) },
  }
}

/** Esquece o que foi digitado para um produto que saiu da escolha. */
export const onlyPicked = <T,>(typed: Record<number, T>, picked: Picked[]) =>
  Object.fromEntries(picked.filter((p) => p.product.id in typed).map((p) => [p.product.id, typed[p.product.id]!])) as Record<number, T>

/** Valores já usados, do mais comum para o menos comum, sem repetir por causa de acento ou maiúscula. */
export function usedValues(products: Product[], field: 'brand' | 'category'): string[] {
  const seen = new Map<string, { text: string; n: number }>()
  for (const p of products) {
    const text = p[field]
    if (!text) continue
    const known = seen.get(fold(text))
    if (known) known.n++
    else seen.set(fold(text), { text, n: 1 })
  }
  return [...seen.values()].sort((a, b) => b.n - a.n || a.text.localeCompare(b.text, 'pt-BR')).map((v) => v.text)
}
