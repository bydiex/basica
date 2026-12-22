import { HandHelping, PackagePlus, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatMoney } from '@shared/money'
import type { createProductInput, In } from '@shared/schemas'
import type { Product } from '@shared/types'
import { useSave } from '@/api/client'
import { useCurrent } from '@/api/session'
import { Button, LinkButton, PageHeader, Thumb } from '@/ui'
import { InHome } from './Counts'
import { lastList } from './data'
import { ProductForm, type Draft } from './ProductForm'

export default function NewProductPage() {
  const { settings } = useCurrent()
  const create = useSave<Product, In<typeof createProductInput>>('POST', '/products')
  const [created, setCreated] = useState<Product | null>(null)
  const [round, setRound] = useState(0)

  if (created) return <Created product={created} again={() => { setRound(round + 1); setCreated(null) }} previous={setCreated} />
  return (
    <div className="page page-narrow">
      <PageHeader title="Novo produto" back={lastList.url} backLabel="Produtos">{round > 0 && 'O anterior já está guardado.'}</PageHeader>
      <ProductForm key={round} start={blank(settings.defaultMinStock)} submitLabel="Salvar produto" onSave={create.mutateAsync} onSaved={setCreated} />
    </div>
  )
}

const blank = (minStock: number): Draft => ({ name: '', priceCents: null, costCents: null, brand: '', category: '', code: '', minStock, initialStock: 0 })

function Created({ product, again }: { product: Product; again: () => void }) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { window.scrollTo(0, 0); title.current?.focus({ preventScroll: true }); document.title = `${product.name} | Básica` }, [product.name])
  return (
    <div className="page page-narrow prod-created">
      <Thumb url={product.photoUrl} name={product.name} size={132} />
      <div className="stack gap-1">
        <h1 tabIndex={-1} ref={title}>Pronto! {product.name} já está nos seus produtos.</h1>
        <p className="prod-created-line"><span className="num">{formatMoney(product.priceCents)}</span><InHome n={product.stock} /></p>
      </div>
      <div className="prod-created-actions">
        <Button size="lg" onClick={again}><Plus aria-hidden />Cadastrar outro</Button>
        {product.stock > 0
          ? <LinkButton size="lg" variant="secondary" to={`/entregar?produto=${product.id}`}><HandHelping aria-hidden />Entregar para alguém</LinkButton>
          : <LinkButton size="lg" variant="secondary" to={`/chegou?produto=${product.id}`}><PackagePlus aria-hidden />Chegou produto</LinkButton>}
        <LinkButton size="lg" variant="quiet" to={`/produtos/${product.id}`}>Ver o produto</LinkButton>
      </div>
    </div>
  )
}
