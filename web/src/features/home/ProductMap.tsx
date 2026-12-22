import { House, PackagePlus } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { formatMoney, plural } from '@shared/money'
import type { Home } from '@shared/types'
import { Avatar, Button, Empty, LinkButton, Rolling, Section } from '@/ui'
import { dueWords, firstName } from './words'

const FIRST_SHOWN = 6
const count = new Intl.NumberFormat('pt-BR')
const products = (n: number) => plural(n, 'produto', 'produtos')
/** O número só aparece na barra quando cabe inteiro. */
const digits = (n: number) => (n < 100 ? 'short' : n < 1000 ? 'medium' : 'long')

type Holder = Home['holders'][number]

function Reading({ stock, holders, active }: Pick<Home, 'stock' | 'holders'> & { active: number | 'home' | null }) {
  const holder = holders.find((h) => h.personId === active)
  if (holder)
    return <><strong>{holder.name}</strong> está com {products(holder.qty)}, {formatMoney(holder.valueCents)}. {dueWords(holder.nextDueOn)}.</>
  if (active === 'home') return <><strong>Em casa</strong> há {products(stock.home)}, {formatMoney(stock.homeValueCents)}.</>
  if (!holders.length) return <>Está tudo em casa. Quando você entregar para alguém, aparece aqui.</>
  return <>Escolha uma pessoa para ver o que está com ela.</>
}

function HolderRow({ holder, on, setActive }: { holder: Holder; on: boolean; setActive: (id: number | null) => void }) {
  const enter = () => setActive(holder.personId)
  const leave = () => setActive(null)
  return (
    <li>
      <Link className="item home-holder" to={`/pessoas/${holder.personId}`} data-on={on || undefined} onPointerEnter={enter} onPointerLeave={leave} onFocus={enter} onBlur={leave}>
        <Avatar id={holder.personId} name={holder.name} size={44} />
        <span className="grow stack">
          <span className="item-title home-name">{holder.name}</span>
          <span className={holder.overdue ? 'item-sub home-late' : 'item-sub'}>{dueWords(holder.nextDueOn)}</span>
        </span>
        <span className="item-end stack"><strong className="num">{products(holder.qty)}</strong><span className="item-sub num">{formatMoney(holder.valueCents)}</span></span>
      </Link>
    </li>
  )
}

/** Cada parte da barra tem a largura da sua quantidade. A lista embaixo diz o mesmo em palavras e recebe o teclado. */
export function ProductMap({ stock, holders }: Pick<Home, 'stock' | 'holders'>) {
  const [active, setActive] = useState<number | 'home' | null>(null)
  const [all, setAll] = useState(false)
  const total = stock.home + stock.out
  const hidden = holders.length - FIRST_SHOWN

  if (total === 0)
    return (
      <Section title="Onde estão seus produtos">
        <Empty icon={PackagePlus} title="Nenhum produto em casa nem com as pessoas" action={<LinkButton variant="secondary" to="/chegou">Registrar o que chegou</LinkButton>}>
          Quando chegar mais, registre a quantidade para ver aqui onde está cada um.
        </Empty>
      </Section>
    )

  return (
    <Section title="Onde estão seus produtos">
      <div className="home-map">
        <div className="home-ends">
          <div className="home-end">
            <span className="home-end-label">Em casa</span>
            <span className="home-end-qty"><Rolling value={stock.home} format={(n) => count.format(n)} /></span>
            <span className="small muted num">{formatMoney(stock.homeValueCents)}</span>
          </div>
          <div className="home-end home-end-out">
            <span className="home-end-label">Com as pessoas</span>
            <span className="home-end-qty"><Rolling value={stock.out} format={(n) => count.format(n)} /></span>
            <span className="small muted num">{formatMoney(stock.outValueCents)}</span>
          </div>
        </div>

        <div className="home-bar" aria-hidden data-active={active !== null || undefined} onPointerLeave={() => setActive(null)}>
          {stock.home > 0 && (
            <Link className="home-seg home-seg-in" to="/produtos" tabIndex={-1} data-on={active === 'home' || undefined} onPointerEnter={() => setActive('home')}
              style={{ flexGrow: stock.home, '--all': total } as CSSProperties}>
              <span className="home-seg-text"><House className="home-seg-icon" /><b className="home-seg-qty" data-size={digits(stock.home)}>{count.format(stock.home)}</b><span className="home-seg-name">Em casa</span></span>
            </Link>
          )}
          {holders.map((h) => (
            <Link key={h.personId} className="home-seg home-seg-out" to={`/pessoas/${h.personId}`} tabIndex={-1} data-on={active === h.personId || undefined}
              onPointerEnter={() => setActive(h.personId)} style={{ flexGrow: h.qty }}>
              <span className="home-seg-text"><b className="home-seg-qty" data-size={digits(h.qty)}>{count.format(h.qty)}</b><span className="home-seg-name">{firstName(h.name)}</span></span>
            </Link>
          ))}
        </div>
        <p className="home-reading"><Reading stock={stock} holders={holders} active={active} /></p>
      </div>

      {holders.length > 0 && (
        <ul className="home-holders" aria-label="Quem está com seus produtos">
          {(all ? holders : holders.slice(0, FIRST_SHOWN)).map((h) => <HolderRow key={h.personId} holder={h} on={active === h.personId} setActive={setActive} />)}
        </ul>
      )}
      {hidden > 0 && (
        <Button variant="quiet" className="home-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Mostrar menos' : `Mostrar mais ${plural(hidden, 'pessoa', 'pessoas')}`}
        </Button>
      )}
    </Section>
  )
}
