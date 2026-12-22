import { useSave } from '@/api/client'
import { toast, toastError } from '@/ui'
import type { PaymentMethod, Sale } from '@shared/types'

export const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'pix', label: 'Pix' }, { value: 'dinheiro', label: 'Dinheiro' }, { value: 'cartao', label: 'Cartão' }, { value: 'outro', label: 'Outro' },
]
export const methodLabel = (method: PaymentMethod) => METHODS.find((m) => m.value === method)?.label ?? 'Outro'

/** Serve ao aviso com "Desfazer" (que vive depois da troca de tela) e ao detalhe da venda. */
export function useUndoSale() {
  const save = useSave<Sale, number>('POST', (id) => `/direct-sales/${id}/cancel`, () => undefined)
  return {
    busy: save.isPending,
    undo: (id: number) => save.mutateAsync(id).then(
      (sale) => { toast(sale.qty === 1 ? 'Venda desfeita. O produto voltou para casa.' : 'Venda desfeita. Os produtos voltaram para casa.'); return true },
      (e: unknown) => { toastError(e); return false },
    ),
  }
}
