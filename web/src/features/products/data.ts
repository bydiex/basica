import { useState } from 'react'
import { useSearchParams } from 'react-router'
import type { Product } from '@shared/types'
import { useApi } from '@/api/client'
import type { Picked } from './ProductPicker'
import { fold } from './search'

export const PRODUCTS = '/products?status=active'
export const useProducts = () => useApi<Product[]>(PRODUCTS)

/** Última lista vista, com a busca e os filtros: é para lá que o "voltar" leva. */
export const lastList = { url: '/produtos' }

/** Escolha de produtos de uma tela, começando pelo produto de `?produto=`. */
export function usePicked(limitToStock: boolean) {
  const [params] = useSearchParams()
  const { data } = useProducts()
  const [chosen, setChosen] = useState<Picked[] | null>(null)
  const first = data?.find((p) => p.id === Number(params.get('produto')))
  const picked = chosen ?? (first && (!limitToStock || first.stock > 0) ? [{ product: first, qty: 1 }] : [])
  return { picked, setPicked: setChosen, touched: chosen !== null && chosen.length > 0 }
}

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
