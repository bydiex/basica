import { TriangleAlert } from 'lucide-react'
import { plural } from '@shared/money'
import type { Product } from '@shared/types'
import { Badge } from '@/ui'

export const InHome = ({ n }: { n: number }) =>
  n > 0 ? <span className="prod-home">{plural(n, 'em casa', 'em casa')}</span> : <span className="prod-none">Nenhum em casa</span>

export const WithPeople = ({ n }: { n: number }) => n > 0 ? <span className="prod-out">{plural(n, 'com as pessoas', 'com as pessoas')}</span> : null

export const LowBadge = ({ product }: { product: Product }) =>
  product.low && !product.archived ? <Badge tone={product.stock === 0 ? 'bad' : 'warn'}><TriangleAlert size={15} aria-hidden />{product.stock === 0 ? 'Acabou em casa' : 'Acabando'}</Badge> : null
