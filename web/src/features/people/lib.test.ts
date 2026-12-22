import { describe, expect, it } from 'vitest'
import type { DeliveryDetail, HoldingLine, Payment, Person, SettlementDetail } from '@shared/types'
import {
  ago, agreedDay, buildHistory, deliveryMessage, dueDay, dueError, dueWords, firstName, maskPhone, parsePercent, phoneDigits, reminderMessage,
  searchPeople, settlementMessage, whatsAppUrl,
} from './lib'

const flat = (text: string) => text.replace(/\u00a0/g, ' ')
const person: Person = { id: 1, name: 'Ana Paula Souza', phone: '(31) 98888-7777', city: 'Betim', note: null, commissionBp: 3000, archived: false, createdAt: '' }
const ref = (id: number, name: string) => ({ id, name, brand: null, photoUrl: null })
const holding = (over: Partial<HoldingLine> = {}): HoldingLine => ({ product: ref(1, 'Malbec'), qty: 2, valueCents: 20_000, since: '2026-12-01', dueOn: '2027-01-20', items: [], ...over })

describe('nomes e busca', () => {
  it('chama pelo primeiro nome, guardando o tratamento', () => {
    expect(firstName('Ana Paula Souza')).toBe('Ana')
    expect(firstName('Dona Maria Alves')).toBe('Dona Maria')
    expect(firstName('  Zé ')).toBe('Zé')
  })
  it('acha sem acento, por cidade e por número', () => {
    const people = [{ name: 'João Antônio', city: 'Contagem', phone: '(31) 98888-7777' }, { name: 'Bia', city: null, phone: null }]
    expect(searchPeople(people, 'joao anto')).toHaveLength(1)
    expect(searchPeople(people, 'CONTAGEM')).toHaveLength(1)
    expect(searchPeople(people, '8888')).toHaveLength(1)
    expect(searchPeople(people, ' ')).toHaveLength(2)
  })
})

describe('telefone', () => {
  it('escreve a máscara conforme digita e aceita colar com 55', () => {
    expect(maskPhone('31')).toBe('31')
    expect(maskPhone('319')).toBe('(31) 9')
    expect(maskPhone('3133334444')).toBe('(31) 3333-4444')
    expect(maskPhone('+55 31 98888-7777')).toBe('(31) 98888-7777')
    expect(phoneDigits('55 99999-1234')).toBe('55999991234')
  })
  it('monta o endereço do WhatsApp, com ou sem número', () => {
    expect(whatsAppUrl('(31) 98888-7777', 'Oi, você')).toBe('https://wa.me/5531988887777?text=Oi%2C%20voc%C3%AA')
    expect(whatsAppUrl(null, 'Oi')).toBe('https://wa.me/?text=Oi')
    expect(whatsAppUrl('(31) 98888-7777', '')).toBe('https://wa.me/5531988887777')
  })
})

describe('comissão', () => {
  it.each([['30', 3000], ['12,5', 1250], ['0', 0], ['100%', 10_000], ['101', null], ['', null], ['abc', null]])('%s', (text, bp) => {
    expect(parsePercent(text)).toBe(bp)
  })
})

describe('dias em palavras', () => {
  const base = '2026-12-22'
  it.each([
    [null, 'sem dia de acerto'], ['2026-12-22', 'acerto hoje'], ['2026-12-23', 'acerto amanhã'], ['2026-12-25', 'acerto em 3 dias'],
    ['2027-02-10', 'acerto em 10 de fevereiro de 2027'], ['2026-12-21', 'atrasado desde ontem'], ['2026-12-17', 'atrasado há 5 dias'],
    ['2026-10-01', 'atrasado desde 1 de outubro'],
  ])('%s', (day, words) => expect(dueWords(day, base).replace('1º', '1')).toBe(words))
  it('conta há quanto tempo', () => {
    expect(ago('2026-12-22', base)).toBe('hoje')
    expect(ago('2026-12-12', base)).toBe('há 10 dias')
    expect(ago('2026-09-22', base)).toBe('há 3 meses')
  })
  it('o próximo acerto conta do dia escolhido', () => {
    expect(dueDay({ kind: 'days', days: 30 }, base)).toBe('2027-01-21')
    expect(dueDay({ kind: 'none' }, base)).toBeNull()
    expect(dueError({ kind: 'date', day: '' }, base)).toBeDefined()
    expect(dueError({ kind: 'date', day: '2026-12-01' }, base)).toBeDefined()
    expect(dueError({ kind: 'date', day: '2027-01-01' }, base)).toBeUndefined()
    expect(dueError({ kind: 'date', day: base }, base)).toBeUndefined()
  })
  it('só há um dia combinado quando ele é o mesmo para tudo que está com a pessoa', () => {
    const d = (dueOn: string | null, remaining = 1, canceled = false) => ({ id: 1, deliveredOn: base, dueOn, qty: 1, sold: 0, returned: 0, remaining, valueCents: 1, canceled, note: null })
    expect(agreedDay({ deliveries: [d('2027-01-10'), d('2027-01-10'), d('2026-12-01', 0), d('2026-12-02', 0, true)] })).toBe('2027-01-10')
    expect(agreedDay({ deliveries: [d('2027-01-10'), d(null)] })).toBeNull()
    expect(agreedDay({ deliveries: [d(null)] })).toBeNull()
    expect(agreedDay({ deliveries: [] })).toBeNull()
  })
})

describe('história', () => {
  it('junta tudo do mais novo para o mais antigo, sem repetir o pagamento do acerto', () => {
    const pay = (id: number, settlementId: number | null, paidOn: string): Payment => ({ id, personId: 1, settlementId, paidOn, amountCents: 100, method: 'pix', note: null, canceled: false })
    const events = buildHistory({
      deliveries: [
        { id: 1, deliveredOn: '2026-12-01', dueOn: null, qty: 2, sold: 0, returned: 0, remaining: 2, valueCents: 1, canceled: false, note: null },
        { id: 2, deliveredOn: '2026-12-10', dueOn: null, qty: 2, sold: 0, returned: 0, remaining: 2, valueCents: 1, canceled: false, note: null },
      ],
      settlements: [{ id: 7, settledOn: '2026-12-10', sold: 1, returned: 0, totalCents: 1, commissionCents: 0, netCents: 1, paidCents: 1, canceled: false }],
      payments: [pay(1, 7, '2026-12-10'), pay(2, null, '2026-12-15'), { ...pay(3, 7, '2026-12-10'), canceled: true }],
    })
    expect(events.map((e) => `${e.kind}-${e.id}`)).toEqual(['payment-2', 'delivery-2', 'payment-3', 'settlement-7', 'delivery-1'])
  })
})

describe('mensagens', () => {
  it('entrega: produtos, total, a parte de cada um e o dia', () => {
    const d: DeliveryDetail = {
      id: 1, person, deliveredOn: '2026-12-22', dueOn: '2027-01-21', qty: 3, sold: 0, returned: 0, remaining: 3, valueCents: 40_000, canceled: false, note: null, canCancel: true,
      items: [
        { id: 1, product: ref(1, 'Malbec'), qty: 2, sold: 0, returned: 0, remaining: 2, priceCents: 15_000, commissionBp: 3000 },
        { id: 2, product: ref(2, 'Egeo'), qty: 1, sold: 0, returned: 0, remaining: 1, priceCents: 10_000, commissionBp: 3000 },
      ],
    }
    const text = flat(deliveryMessage(d))
    expect(text).toContain('Oi, Ana!')
    expect(text).toContain('• 2 Malbec, R$ 150,00 cada')
    expect(text).toContain('3 produtos, R$ 400,00')
    expect(text).toContain('você fica com R$ 120,00 e me paga R$ 280,00')
    expect(text).toContain('Nosso acerto: 21 de janeiro')
  })
  it('acerto: vendidos, valores, o que falta, o que continua e a próxima data', () => {
    const s: SettlementDetail = {
      id: 1, person, settledOn: '2026-12-22', note: null, sold: 3, returned: 1, totalCents: 45_000, commissionCents: 13_500, netCents: 31_500, paidCents: 20_000,
      canceled: false, canCancel: true, stillHolding: 2, balanceCents: 11_500, payments: [],
      lines: [
        { product: ref(1, 'Malbec'), sold: 3, returned: 0, totalCents: 45_000, commissionCents: 13_500 },
        { product: ref(2, 'Egeo'), sold: 0, returned: 1, totalCents: 0, commissionCents: 0 },
      ],
    }
    const text = flat(settlementMessage(s, [holding()]))
    for (const part of ['Você vendeu 3 produtos', '• 3 Malbec: R$ 450,00', '• 1 Egeo', 'Sua comissão: R$ 135,00', 'Você pagou: R$ 200,00', 'Falta pagar: R$ 115,00', 'Continuam com você', '• 2 Malbec', '20 de janeiro'])
      expect(text).toContain(part)
    expect(flat(settlementMessage({ ...s, balanceCents: 0, stillHolding: 0 }, []))).toContain('Está tudo pago')
  })
  it('uma lista enorme não vira uma mensagem sem fim', () => {
    const many = Array.from({ length: 40 }, (_, i) => holding({ product: ref(i, `Produto ${i}`) }))
    const text = reminderMessage({ name: 'Ana', holding: many, balanceCents: 0 }, '2026-12-22')
    expect(text.match(/•/g)).toHaveLength(26)
    expect(text).toContain('e mais 15')
  })
  it('sem produto e sem dívida, a conversa abre em branco', () => {
    expect(reminderMessage({ name: 'Ana', holding: [], balanceCents: 0 })).toBe('')
  })
})
