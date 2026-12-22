import { useId, useState } from 'react'
import { today } from '@shared/dates'
import type { dueInput, In } from '@shared/schemas'
import type { HoldingLine, PersonDetail } from '@shared/types'
import { useSave } from '@/api/client'
import { Button, Dialog, Notice, toast, toastError } from '@/ui'
import { agreedDay, dayWords, dueDay, dueError, firstName, products, type DueChoice } from './lib'
import { DuePicker } from './parts'

/** Muda só o dia do acerto. `onDone` leva para outro lugar depois de gravar; sem ele, a janela só fecha. */
export function DueDialog({ person, open, onClose, onDone = onClose }: { person: PersonDetail; open: boolean; onClose: () => void; onDone?: () => void }) {
  const form = useId()
  const who = firstName(person.name)
  const base = today()
  const [choice, setChoice] = useState<DueChoice>({ kind: 'days', days: 7 })
  const save = useSave<HoldingLine[], In<typeof dueInput>>('POST', `/people/${person.id}/due`)
  const day = dueDay(choice, base)
  const problem = dueError(choice, base)

  const submit = async () => {
    if (!day || problem) return
    const before = agreedDay(person)
    try { await save.mutateAsync({ dueOn: day }) } catch { return }
    // Uma data que já passou não pode ser combinada de novo, então só há o que desfazer quando a anterior ainda vale.
    const undo = before && before >= base && before !== day
      ? { label: 'Desfazer', run: () => void save.mutateAsync({ dueOn: before }).then(() => toast(`O acerto com ${who} voltou para ${dayWords(before)}.`), toastError) }
      : undefined
    toast(`Acerto com ${who} combinado para ${dayWords(day)}.`, { action: undo })
    onDone()
  }

  return (
    <Dialog open={open} onClose={onClose} title={`Que dia fica o acerto com ${who}?`}
      footer={<><Button variant="secondary" onClick={onClose}>Voltar</Button><Button type="submit" form={form} disabled={!day || Boolean(problem)} busy={save.isPending}>Mudar a data</Button></>}>
      <form id={form} className="stack gap-3" noValidate onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <p className="muted">{person.nextDueOn ? `Agora está para ${dayWords(person.nextDueOn)}.` : 'Ainda não tem dia combinado.'} Só a data muda: {products(person.itemsOut)} {person.itemsOut === 1 ? 'continua' : 'continuam'} com {who}.</p>
        <DuePicker label="Novo dia do acerto" presets={[7, 15, 30]} base={base} value={choice} onChange={setChoice} />
        {save.error && <Notice tone="bad">{save.error.message}</Notice>}
      </form>
    </Dialog>
  )
}
