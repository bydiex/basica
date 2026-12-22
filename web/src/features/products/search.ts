import type { Product } from '@shared/types'

/** Tira acento e maiúscula para "água" e "AGUA" serem a mesma busca. */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()

type Searchable = Pick<Product, 'name' | 'brand' | 'category' | 'code'>
const folded = new WeakMap<Searchable, string>()
function haystack(p: Searchable) {
  const known = folded.get(p)
  if (known !== undefined) return known
  const text = fold([p.name, p.brand, p.category, p.code].filter(Boolean).join(' '))
  folded.set(p, text)
  return text
}

/** Todas as palavras precisam aparecer, em qualquer ordem. */
export function searchProducts<T extends Searchable>(products: T[], query: string): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return words.length ? products.filter((p) => words.every((w) => haystack(p).includes(w))) : products
}

/** Leitor de código de barras escreve o código e aperta Enter. */
export const byCode = <T extends Searchable>(products: T[], query: string) => {
  const code = fold(query)
  return code ? products.find((p) => p.code && fold(p.code) === code) : undefined
}
