import { useState } from 'react'
import { plural } from '@shared/money'
import type { In, stockChangeInput } from '@shared/schemas'
import type { Product } from '@shared/types'
import { useSave } from '@/api/client'
import { Button, Dialog, Field, Notice, TextInput, toast } from '@/ui'
import { InHome } from './Counts'
import { StepField } from './forms'

export type StockChange = In<typeof stockChangeInput>['kind']

const units = (n: number) => plural(n, 'unidade', 'unidades')

/** Chegou mais, contagem corrigida ou perda: três perguntas curtas sobre a mesma quantidade. */
export function StockDialog({ product: current, kind, onClose }: { product: Product; kind: StockChange; onClose: () => void }) {
  const [product] = useState(current)
  const [qty, setQty] = useState(kind === 'ajuste' ? product.stock : 1)
  const [note, setNote] = useState('')
  const save = useSave<Product, In<typeof stockChangeInput>>('POST', `/products/${product.id}/stock`)
  const diff = qty - product.stock

  const text = {
    entrada: {
      title: 'Chegou mais', question: 'Quantos chegaram?', action: `Guardar ${units(qty)}`,
      result: `Vai ficar com ${plural(product.stock + qty, 'em casa', 'em casa')}.`,
    },
    ajuste: {
      title: 'Corrigir a contagem', question: 'Quantos você contou?', action: diff === 0 ? 'A contagem está certa' : `Corrigir para ${qty}`,
      result: diff === 0 ? 'É o mesmo número que está anotado aqui.' : `Aqui estava ${product.stock}. ${units(Math.abs(diff))} a ${diff > 0 ? 'mais' : 'menos'}.`,
    },
    perda: {
      title: 'Estragou ou sumiu', question: 'Quantos estragaram ou sumiram?', action: `Tirar ${units(qty)} de casa`,
      result: product.stock === qty ? 'Não vai sobrar nenhum em casa.' : `Vai ficar com ${plural(product.stock - qty, 'em casa', 'em casa')}.`,
    },
  }[kind]

  const submit = () => {
    if (kind === 'ajuste' && diff === 0) return onClose()
    save.mutate({ kind, qty, note }, {
      onSuccess: (now) => { toast(`${now.name}: agora ${now.stock === 0 ? 'nenhum em casa' : plural(now.stock, 'em casa', 'em casa')}.`); onClose() },
    })
  }

  return (
    <Dialog open onClose={onClose} title={text.title} footer={<><Button variant="secondary" onClick={onClose}>Voltar</Button><Button busy={save.isPending} onClick={submit}>{text.action}</Button></>}>
      <p className="prod-dialog-product"><strong>{product.name}</strong><InHome n={product.stock} /></p>
      <StepField label={text.question} name={text.question} value={qty} onChange={setQty} min={kind === 'ajuste' ? 0 : 1} max={kind === 'perda' ? product.stock : undefined} hint={text.result} />
      {kind === 'ajuste' && product.out > 0 && <p className="small muted">Conte só o que está em casa. {product.out === 1 ? 'O que está com as pessoas não entra' : `Os ${product.out} que estão com as pessoas não entram`} aqui.</p>}
      {kind === 'perda' && <Field label="O que aconteceu?" optional>{(p) => <TextInput {...p} value={note} maxLength={300} placeholder="Ex.: o vidro quebrou" onChange={(e) => setNote(e.target.value)} />}</Field>}
      {save.error && <Notice tone="bad">{save.error.message}</Notice>}
    </Dialog>
  )
}
