import { Archive, ArchiveRestore, ClipboardPen, HandHelping, HeartCrack, PackagePlus, Pencil, Receipt, Tag, Undo2, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { relativeDay } from '@shared/dates'
import { formatMoney, plural } from '@shared/money'
import type { Product, ProductDetail, StockMove } from '@shared/types'
import { useApi, useSave } from '@/api/client'
import { Avatar, Button, Confirm, Dialog, Item, LinkButton, LoadError, LoadingList, Notice, PageHeader, Section, Skeleton, Split, Stat, Thumb, toast, toastError } from '@/ui'
import { InHome, LowBadge, WithPeople } from './Counts'
import { lastList } from './data'
import { dayTitle, momentTitle } from './days'
import { moveSentence } from './moves'
import './products.css'
import { StockDialog, type StockChange } from './StockDialog'

export default function ProductPage() {
  const { id = '' } = useParams()
  const { data: product, error, refetch } = useApi<ProductDetail>(`/products/${id}`)
  if (product) return <Detail key={product.id} product={product} />
  return (
    <div className="page">
      <PageHeader title="Produto" back={lastList.url} backLabel="Produtos" />
      {error ? <LoadError error={error} retry={refetch} /> : <div className="prod-detail"><div className="prod-detail-photo"><Skeleton height={280} /></div><div className="prod-detail-main"><LoadingList rows={4} /></div></div>}
    </div>
  )
}

function Detail({ product: p }: { product: ProductDetail }) {
  const [change, setChange] = useState<StockChange | null>(null)
  const [archiving, setArchiving] = useState(false)
  const restore = useSave<Product>('POST', `/products/${p.id}/restore`)
  const total = p.stock + p.out
  const about = [p.brand, p.category, p.code && `Código ${p.code}`].filter(Boolean).join(' · ')

  return (
    <div className="page">
      <PageHeader title={p.name} back={lastList.url} backLabel="Produtos" actions={<LinkButton variant="secondary" to={`/produtos/${p.id}/editar`}><Pencil aria-hidden />Editar</LinkButton>}>{about}</PageHeader>
      {p.archived && (
        <Notice>
          <p>Este produto está arquivado e não aparece nas suas listas.</p>
          <Button variant="quiet" busy={restore.isPending} onClick={() => restore.mutate(undefined, { onSuccess: () => toast(`${p.name} voltou para os seus produtos.`), onError: toastError })}><ArchiveRestore aria-hidden />Trazer de volta</Button>
        </Notice>
      )}
      <div className="prod-detail">
        <div className="prod-detail-photo">
          {p.photoUrl
            ? <img src={p.photoUrl} alt={`Foto de ${p.name}`} />
            : <div className="prod-nophoto"><Thumb url={null} name={p.name} size={72} /><Link to={`/produtos/${p.id}/editar`}>Colocar foto</Link></div>}
        </div>

        <div className="prod-detail-main">
          <section className="stack gap-3" aria-label="Onde está">
            <div className="prod-detail-price"><span className="num">{formatMoney(p.priceCents)}</span><LowBadge product={p} /></div>
            <div className="stack gap-2">
              <p className="prod-detail-where"><InHome n={p.stock} /><WithPeople n={p.out} /></p>
              {total > 0 && (
                <Split height={18} label={[`${p.stock} em casa`, ...p.holders.map((h) => `${h.qty} com ${h.personName}`)].join(', ')}
                  parts={[{ key: 'casa', value: p.stock, color: 'var(--home)' }, ...p.holders.map((h) => ({ key: h.personId, value: h.qty, color: 'var(--out)' }))]} />
              )}
            </div>
            {!p.archived && (
              <div className="prod-detail-actions">
                {p.stock > 0 && <LinkButton to={`/entregar?produto=${p.id}`}><HandHelping aria-hidden />Entregar</LinkButton>}
                {p.stock > 0 && <LinkButton variant="secondary" to={`/vender?produto=${p.id}`}><Tag aria-hidden />Vendi</LinkButton>}
                <Button variant={p.stock > 0 ? 'secondary' : 'primary'} onClick={() => setChange('entrada')}><PackagePlus aria-hidden />Chegou mais</Button>
              </div>
            )}
          </section>

          {p.holders.length > 0 && (
            <Section title="Quem está com ele">
              <ul className="list">
                {p.holders.map((h) => (
                  <Item key={h.personId} to={`/pessoas/${h.personId}`} lead={<Avatar id={h.personId} name={h.personName} />} title={h.personName}
                    sub={`Desde ${lower(dayTitle(h.since))}`} end={<strong className="prod-holder-qty">{plural(h.qty, 'unidade', 'unidades')}</strong>} />
                ))}
              </ul>
            </Section>
          )}

          <Section title="O que já vendeu" action={p.sold > 0 && <Link to={`/vendas?periodo=tudo&produto=${p.id}`}>Ver as vendas</Link>}>
            {p.sold === 0 ? <p className="muted">Nenhum vendido ainda.</p> : (
              <div className="stats prod-detail-stats">
                <Stat label="Vendidos" value={p.sold.toLocaleString('pt-BR')} sub={p.lastSoldOn ? `O último ${relativeDay(p.lastSoldOn)}` : undefined} />
                <Stat label="Total das vendas" value={formatMoney(p.revenueCents)} />
                <Stat label="Rendeu para você" value={formatMoney(p.profitCents)} sub={p.costCents > 0 ? 'Já sem a comissão e o custo' : 'Já sem a comissão'} />
              </div>
            )}
          </Section>

          <History moves={p.moves} />
        </div>

        {!p.archived && (
          <ul className="list prod-detail-more" aria-label="Outras coisas que você pode fazer">
            <Item onClick={() => setChange('ajuste')} lead={<ClipboardPen aria-hidden />} title="Corrigir a contagem" sub="Contei e deu outro número" />
            {p.stock > 0 && <Item onClick={() => setChange('perda')} lead={<HeartCrack aria-hidden />} title="Estragou ou sumiu" sub="Tirar de casa sem ter vendido" />}
            <Item onClick={() => setArchiving(true)} lead={<Archive aria-hidden />} title="Arquivar" sub="Parei de vender este produto" />
          </ul>
        )}
      </div>
      {change && <StockDialog product={p} kind={change} onClose={() => setChange(null)} />}
      {archiving && <ArchiveDialog product={p} onClose={() => setArchiving(false)} />}
    </div>
  )
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

function ArchiveDialog({ product: p, onClose }: { product: Product; onClose: () => void }) {
  const archive = useSave<Product>('POST', `/products/${p.id}/archive`)
  const held = p.stock + p.out > 0
  const run = () => archive.mutate(undefined, {
    onSuccess: () => { toast(`${p.name} foi arquivado. Dá para trazer de volta quando quiser.`); onClose() },
  })
  if (held)
    return (
      <Dialog open onClose={onClose} title="Ainda não dá para arquivar" footer={<Button onClick={onClose}>Entendi</Button>}>
        <p>Para arquivar, este produto não pode ter nenhuma unidade em casa nem com as pessoas. Agora tem:</p>
        <p className="prod-detail-where"><InHome n={p.stock} /><WithPeople n={p.out} /></p>
      </Dialog>
    )
  return (
    <Confirm open onClose={onClose} onConfirm={run} busy={archive.isPending} title={`Arquivar ${p.name}?`} action="Arquivar produto">
      <p>Ele sai das suas listas, mas o que já foi vendido continua guardado. Dá para trazer de volta quando quiser.</p>
      {archive.error && <Notice tone="bad">{archive.error.message}</Notice>}
    </Confirm>
  )
}

const looks: Record<StockMove['kind'], { icon: LucideIcon; tone: 'home' | 'out' | 'sold' | 'plain' }> = {
  inicial: { icon: PackagePlus, tone: 'home' }, entrada: { icon: PackagePlus, tone: 'home' }, devolucao: { icon: Undo2, tone: 'home' },
  entrega: { icon: HandHelping, tone: 'out' }, venda: { icon: Receipt, tone: 'sold' },
  ajuste: { icon: ClipboardPen, tone: 'plain' }, perda: { icon: HeartCrack, tone: 'plain' }, cancelamento: { icon: Undo2, tone: 'plain' },
}

function History({ moves }: { moves: StockMove[] }) {
  const [shown, setShown] = useState(6)
  if (moves.length === 0) return null
  return (
    <Section title="O que aconteceu">
      <ul className="list">
        {moves.slice(0, shown).map((m) => {
          const { icon: Icon, tone } = looks[m.kind]
          return (
            <Item key={m.id} lead={<span className={`prod-move prod-move-${tone}`} aria-hidden><Icon size={20} /></span>} title={moveSentence(m)}
              sub={[momentTitle(m.createdAt), m.userName, m.note].filter(Boolean).join(' · ')} />
          )
        })}
      </ul>
      {moves.length > shown && <div><Button variant="secondary" onClick={() => setShown(shown + 20)}>Ver mais</Button></div>}
    </Section>
  )
}
