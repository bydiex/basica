import type { StockMoveKind } from '../../shared/types'
import type { DB } from '../db/client'
import { ApiError, nowIso } from './http'

/**
 * ÚNICO jeito de mudar products.stock. Grava o movimento e atualiza o saldo juntos,
 * então o saldo é sempre a soma dos movimentos. Chame dentro de write().
 */
export function moveStock(db: DB, m: {
  productId: number; qty: number; kind: StockMoveKind; userId: number; note?: string | null
  refType?: 'delivery' | 'settlement' | 'direct_sale'; refId?: number
}) {
  if (m.qty === 0) return
  const p = db.prepare('SELECT name, stock FROM products WHERE id = ?').get(m.productId) as { name: string; stock: number } | undefined
  if (!p) throw new ApiError(404, 'not_found', 'Este produto não foi encontrado.')
  if (p.stock + m.qty < 0)
    throw new ApiError(409, 'not_enough_stock', p.stock === 0 ? `Não há ${p.name} em casa.` : `Só há ${p.stock} de ${p.name} em casa.`)
  db.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?').run(m.qty, nowIso(), m.productId)
  db.prepare(`INSERT INTO stock_moves (product_id, kind, qty, note, ref_type, ref_id, user_id, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(m.productId, m.kind, m.qty, m.note ?? null, m.refType ?? null, m.refId ?? null, m.userId, nowIso())
}
