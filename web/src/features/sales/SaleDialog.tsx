import { formatMoney, plural } from '@shared/money'
import type { Sale } from '@shared/types'
import { dayTitle } from '@/features/products/days'
import { Badge, Button, Dialog, Thumb } from '@/ui'
import { methodLabel, useUndoSale } from './sale'

/** Detalhe de uma venda minha. `partial`: a lista está filtrada por um produto, então a venda pode ter outros. */
export function SaleDialog({ sale, partial, onClose }: { sale: Sale; partial: boolean; onClose: () => void }) {
  const { undo, busy } = useUndoSale()
  const run = async () => { if (await undo(sale.refId)) onClose() }
  const facts = [
    ['Dia', dayTitle(sale.soldOn)],
    ['Quem comprou', sale.customerName],
    ['Como você recebeu', sale.method && methodLabel(sale.method)],
    ['Anotação', sale.note],
  ].filter((f): f is [string, string] => Boolean(f[1]))

  return (
    <Dialog open onClose={onClose} title="Venda minha"
      footer={sale.canceled ? <Button variant="secondary" onClick={onClose}>Fechar</Button> : <><Button variant="secondary" onClick={onClose}>Fechar</Button><Button variant="danger" busy={busy} onClick={run}>Desfazer venda</Button></>}>
      {sale.canceled && <p className="row gap-1 wrap"><Badge>Desfeita</Badge><span className="small muted">Os produtos voltaram para casa.</span></p>}
      <dl className="sale-detail">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <ul className="list sale-detail-items">
        {sale.items.map((i) => (
          <li key={`${i.product.id}-${i.priceCents}`}>
            <Thumb url={i.product.photoUrl} name={i.product.name} size={48} />
            <span className="grow stack"><span className="item-title">{i.product.name}</span><span className="item-sub num">{i.qty} × {formatMoney(i.priceCents)}</span></span>
            <span className="num">{formatMoney(i.totalCents)}</span>
          </li>
        ))}
      </ul>
      <p className="sale-detail-total"><span>Total</span><strong className="num">{formatMoney(sale.totalCents)}</strong></p>
      {partial && <p className="small muted">Aqui aparece só o produto do filtro. A venda pode ter outros.</p>}
      {!sale.canceled && <p className="small muted">Registrou por engano? Ao desfazer, {partial ? 'a venda inteira é desfeita e tudo volta' : plural(sale.qty, 'produto volta', 'produtos voltam')} para casa.</p>}
    </Dialog>
  )
}
