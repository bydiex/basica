import { plural } from '@shared/money'
import type { StockMove } from '@shared/types'

const number = new Intl.NumberFormat('pt-BR')
const verb = (n: number, one: string, many: string) => `${n === 1 ? one : many} ${number.format(n)}`

/** O histórico de um produto, contado em frases. */
export function moveSentence({ kind, qty, personName }: Pick<StockMove, 'kind' | 'qty' | 'personName'>): string {
  const n = Math.abs(qty)
  switch (kind) {
    case 'inicial': return `Começou com ${number.format(n)} em casa`
    case 'entrada': return verb(n, 'Chegou', 'Chegaram')
    case 'ajuste': return `Contagem corrigida: ${number.format(n)} a ${qty > 0 ? 'mais' : 'menos'}`
    case 'perda': return verb(n, 'Estragou ou sumiu', 'Estragaram ou sumiram')
    case 'entrega': return `Entregou ${number.format(n)}${personName ? ` para ${personName}` : ''}`
    case 'devolucao': return `${verb(n, 'Voltou', 'Voltaram')}${personName ? ` de ${personName}` : ''}`
    case 'venda': return `Venda minha: ${plural(n, 'unidade', 'unidades')}`
    case 'cancelamento':
      if (qty < 0) return `Acerto${personName ? ` de ${personName}` : ''} desfeito: ${verb(n, 'saiu', 'saíram')} de casa`
      return `${personName ? `Entrega para ${personName} desfeita` : 'Venda minha desfeita'}: ${verb(n, 'voltou', 'voltaram')} para casa`
  }
}
