import { useNavigate, useParams } from 'react-router'
import type { In, updateProductInput } from '@shared/schemas'
import type { Product, ProductDetail } from '@shared/types'
import { useApi, useSave } from '@/api/client'
import { LoadError, LoadingList, PageHeader, toast } from '@/ui'
import { ProductForm } from './ProductForm'

export default function EditProductPage() {
  const { id = '' } = useParams()
  const address = `/produtos/${id}`
  const navigate = useNavigate()
  const { data: product, error, refetch } = useApi<ProductDetail>(`/products/${id}`)
  const update = useSave<Product, In<typeof updateProductInput>>('PATCH', `/products/${id}`)

  return (
    <div className="page page-narrow">
      <PageHeader title="Editar produto" back={address} backLabel={product?.name ?? 'Voltar'}>{product && 'Mudar o preço vale só para as próximas entregas e vendas.'}</PageHeader>
      {product ? (
        <ProductForm key={product.id} product={product} submitLabel="Salvar mudanças"
          start={{
            name: product.name, priceCents: product.priceCents, costCents: product.costCents || null,
            brand: product.brand ?? '', category: product.category ?? '', code: product.code ?? '', minStock: product.minStock, initialStock: 0,
          }}
          onSave={({ initialStock: _, ...fields }) => update.mutateAsync(fields)}
          onSaved={(saved) => { toast(`${saved.name}: mudanças guardadas.`); navigate(address, { replace: true }) }} />
      ) : error ? <LoadError error={error} retry={refetch} /> : <LoadingList rows={4} />}
    </div>
  )
}
