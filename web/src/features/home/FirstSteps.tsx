import { Check } from 'lucide-react'
import type { Home } from '@shared/types'
import { LinkButton } from '@/ui'
import { settlePath } from './words'

interface Step { done: boolean; title: string; text: string; to: string; action: string }

const stepsOf = ({ steps, stock, holders }: Pick<Home, 'steps' | 'stock' | 'holders'>): Step[] => [
  {
    done: steps.hasProduct, title: 'Cadastre seus produtos', to: '/produtos/novo', action: 'Cadastrar produto',
    text: 'Perfume, creme, batom: o que você vende. Com foto fica mais fácil de achar depois.',
  },
  {
    done: steps.hasPerson, title: 'Cadastre quem vende para você', to: '/pessoas/nova', action: 'Cadastrar pessoa',
    text: 'Só o nome já basta para começar.',
  },
  steps.hasProduct && stock.home === 0 && !steps.hasDelivery
    ? {
        done: false, title: 'Entregue os produtos', to: '/chegou', action: 'Registrar o que chegou',
        text: 'Antes de entregar, diga quantos produtos você tem em casa.',
      }
    : {
        done: steps.hasDelivery, title: 'Entregue os produtos', to: '/entregar', action: 'Entregar produtos',
        text: 'Escolha a pessoa e o que ela vai levar. O aplicativo guarda o que saiu e com quem ficou.',
      },
  {
    done: steps.hasSettlement, title: 'Faça o primeiro acerto', to: settlePath(holders), action: 'Fazer acerto',
    text: 'Quando a pessoa voltar, marque o que vendeu e o que devolveu. A conta de quanto você recebe sai pronta.',
  },
]

export function FirstSteps(home: Pick<Home, 'steps' | 'stock' | 'holders'>) {
  const steps = stepsOf(home)
  const done = steps.filter((s) => s.done).length
  const current = steps.findIndex((s) => !s.done)
  return (
    <section className="section" aria-labelledby="primeiros-passos">
      <div className="stack gap-1">
        <h2 id="primeiros-passos">{done === 0 ? 'Vamos começar' : 'Falta pouco para ficar tudo pronto'}</h2>
        <p className="home-guide-text">Depois destes 4 passos você vê aqui onde está cada produto e quanto tem para receber.</p>
      </div>
      <div className="home-progress">
        <div className="home-progress-bar" aria-hidden>{steps.map((s) => <i key={s.title} data-done={s.done || undefined} />)}</div>
        <p className="small muted">{done} de 4 prontos</p>
      </div>
      <ol className="home-steps">
        {steps.map((s, i) => (
          <li key={s.title} data-done={s.done || undefined} aria-current={i === current ? 'step' : undefined}>
            <span className="home-step-mark">{s.done ? <Check size={22} role="img" aria-label="Pronto" /> : i + 1}</span>
            <div className="home-step-body">
              <h3>{s.title}</h3>
              {i === current && <><p>{s.text}</p><LinkButton size="lg" to={s.to}>{s.action}</LinkButton></>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
