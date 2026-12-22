import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement as h, type ComponentType } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { addDays, today } from '@shared/dates'
import type { DeliveryDetail, HoldingLine, Me, PersonDetail, PersonListItem, Product, SettlementDetail } from '@shared/types'
import DeliverPage from './DeliverPage'
import DeliveryReceiptPage from './DeliveryReceiptPage'
import { DueDialog } from './DueDialog'
import PeoplePage from './PeoplePage'
import { PersonEditPage, PersonNewPage } from './PersonFormPage'
import PersonPage from './PersonPage'
import SettlementReceiptPage from './SettlementReceiptPage'
import SettlePage from './SettlePage'

const me: Me = {
  user: { id: 1, name: 'Rosa', email: 'rosa@exemplo.com', role: 'owner', avatarUrl: null, hasPassword: true, hasGoogle: false },
  settings: { storeName: 'Básica', defaultCommissionBp: 3000, defaultDueDays: 30, defaultMinStock: 2 },
}
const holding: HoldingLine[] = Array.from({ length: 40 }, (_, i) => ({
  product: { id: i + 1, name: `Perfume ${i + 1}`, brand: null, photoUrl: null }, qty: 5, valueCents: 50_000, since: addDays(today(), -40), dueOn: addDays(today(), -5),
  items: [{ deliveryItemId: i + 1, deliveredOn: addDays(today(), -40), remaining: 5, priceCents: 10_000, commissionBp: 3000 }],
}))
const listItem: PersonListItem = {
  id: 1, name: 'Ana Paula Souza', phone: null, city: null, note: null, commissionBp: 3000, archived: false, createdAt: '',
  itemsOut: 200, valueOutCents: 2_000_000, balanceCents: 5_000, soldTotal: 0, nextDueOn: addDays(today(), -5), overdue: true, lastSettledOn: null,
}
const person: PersonDetail = { ...listItem, holding, deliveries: [], settlements: [], payments: [], revenueCents: 0, commissionCents: 0 }

function show(Page: ComponentType, path: string, at: string, data: Record<string, unknown>) {
  const client = new QueryClient()
  for (const [key, value] of Object.entries({ '/auth/me': me, ...data })) client.setQueryData([key], value)
  const html = renderToString(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: [at] }, h(Routes, null, h(Route, { path, element: h(Page) })))))
  return html.replace(/<!-- -->/g, '').replace(/&nbsp;|\u00a0/g, ' ')
}
const settle = (over: Partial<PersonDetail> = {}, at = '/pessoas/1/acerto') => show(SettlePage, '/pessoas/:id/acerto', at, { '/people/1': { ...person, ...over } })
const withDraft = (draft: object) => vi.stubGlobal('sessionStorage', { getItem: () => JSON.stringify({ after: '', ...draft }), setItem: () => {}, removeItem: () => {} })
afterEach(() => vi.unstubAllGlobals())

it('acerto: mostra os 40 produtos e começa tudo com a pessoa', () => {
  const html = settle()
  expect(html.match(/Continua com Ana: /g)).toHaveLength(40)
  expect(html).toContain('Levou 5')
  expect(html).toContain('Buscar produto')
  expect(html).not.toContain('NaN')
})

it('acerto: volta de onde parou, com a conta e o que devia antes em separado', () => {
  withDraft({ counts: { 1: { sold: 3, returned: 1 }, 2: { sold: 99, returned: 99 }, 999: { sold: 1, returned: 0 } } })
  const html = settle({}, '/pessoas/1/acerto?passo=receber')
  expect(html).toContain('Continuamos de onde você parou')
  expect(html).toContain('Vendeu 8 produtos')
  expect(html).toContain('menos R$ 240,00')
  expect(html).toContain('Ana já devia antes')
  expect(html).toContain('R$ 610,00')
  expect(html).toContain('191 produtos')
})

it('acerto: a contagem feita antes de outro acerto não vale mais', () => {
  withDraft({ after: '7', counts: { 1: { sold: 3, returned: 0 } } })
  expect(settle()).not.toContain('Continuamos de onde você parou')
})

it('acerto: comissão 0 e crédito maior que a conta', () => {
  withDraft({ counts: { 1: { sold: 1, returned: 0 } } })
  const items = holding[0]!.items.map((i) => ({ ...i, commissionBp: 0 }))
  const html = settle({ holding: [{ ...holding[0]!, items }], balanceCents: -20_000 }, '/pessoas/1/acerto?passo=receber')
  expect(html).toContain('ainda fica com R$ 100,00 de crédito')
  expect(html).not.toContain('(0%)')
})

it('acerto: sem produto com a pessoa, diz o que fazer', () => {
  expect(settle({ holding: [], itemsOut: 0 })).toContain('Registrar pagamento')
  expect(settle({ holding: [], itemsOut: 0, balanceCents: 0 })).toContain('Entregar produtos')
})

it('mudar só a data: na página da pessoa e no acerto enquanto nada foi marcado', () => {
  const portrait = (over: Partial<PersonDetail>) => show(PersonPage, '/pessoas/:id', '/pessoas/1', { '/people/1': { ...person, ...over } })
  expect(portrait({})).toContain('Mudar data')
  expect(portrait({ nextDueOn: null, overdue: false })).toContain('Marcar data')
  expect(portrait({ holding: [], itemsOut: 0, nextDueOn: null, overdue: false })).not.toMatch(/Mudar data|Marcar data/)

  expect(settle()).toContain('Só mudar a data')
  withDraft({ counts: { 1: { sold: 1, returned: 0 } } })
  expect(settle()).not.toContain('Só mudar a data')

  const dialog = show(() => h(DueDialog, { person, open: true, onClose: () => {} }), '/', '/', {})
  for (const text of ['1 semana', '15 dias', '30 dias', 'Escolher data', '200 produtos continuam com Ana']) expect(dialog).toContain(text)
  expect(dialog).not.toMatch(/45 dias|Sem dia certo/)
})

it('pessoas: lista, vazia e retrato', () => {
  const people = show(PeoplePage, '/pessoas', '/pessoas', { '/people?status=active': [listItem, { ...listItem, id: 2, name: 'Bia', itemsOut: 0, valueOutCents: 0, balanceCents: 0, nextDueOn: null, overdue: false }] })
  expect(people).toContain('Atrasado há 5 dias')
  expect(people).toContain('Sem produtos agora')
  expect(show(PeoplePage, '/pessoas', '/pessoas', { '/people?status=active': [] })).toContain('Cadastrar a primeira pessoa')
  const portrait = show(PersonPage, '/pessoas/:id', '/pessoas/1', { '/people/1': person })
  expect(portrait).toContain('Pôr o WhatsApp')
  expect(portrait.match(/5 unidades/g)).toHaveLength(40)
})

it('cadastro: o exemplo da comissão acompanha o número', () => {
  const html = show(PersonNewPage, '/pessoas/nova', '/pessoas/nova?nome=Jo', {})
  expect(html).toContain('<strong>R$ 30</strong> e paga <strong>R$ 70</strong> para você')
  expect(html).toContain('value="Jo"')
  expect(show(PersonEditPage, '/pessoas/:id/editar', '/pessoas/1/editar', { '/people/1': person })).toContain('Faça o acerto')
})

const product: Product = {
  id: 7, name: 'Malbec', brand: null, photoUrl: null, category: null, code: null, photoId: null, costCents: 5_000, priceCents: 15_000, minStock: 0,
  stock: 4, out: 0, sold: 0, low: false, archived: false, createdAt: '',
}
it('entregar: a pessoa e o produto do endereço já vêm escolhidos', () => {
  const data = { '/people?status=active': [listItem], '/products?status=active': [product] }
  expect(show(DeliverPage, '/entregar', '/entregar', data)).toContain('Para quem você vai entregar?')
  const html = show(DeliverPage, '/entregar', '/entregar?pessoa=1&produto=7&passo=conferir', data)
  expect(html).toContain('Entregar 1 produto para Ana')
  expect(html).toContain('R$ 105,00')
})

it('comprovantes: entrega e acerto, também desfeitos', () => {
  const delivery: DeliveryDetail = {
    id: 3, person: listItem, deliveredOn: '2026-12-01', dueOn: null, qty: 2, sold: 0, returned: 0, remaining: 2, valueCents: 30_000, canceled: false, note: null, canCancel: true,
    items: [{ id: 1, product, qty: 2, sold: 0, returned: 0, remaining: 2, priceCents: 15_000, commissionBp: 3000 }],
  }
  const page = (d: DeliveryDetail) => show(DeliveryReceiptPage, '/entregas/:id', '/entregas/3', { '/deliveries/3': d })
  expect(page(delivery)).toContain('Desfazer esta entrega')
  expect(page({ ...delivery, canceled: true, canCancel: false })).toContain('foi desfeita')

  const settlement: SettlementDetail = {
    id: 4, person: listItem, settledOn: '2026-12-22', note: null, sold: 1, returned: 1, totalCents: 15_000, commissionCents: 4_500, netCents: 10_500, paidCents: 10_500, canceled: false, canCancel: true,
    stillHolding: 2, balanceCents: 0, lines: [{ product, sold: 1, returned: 1, totalCents: 15_000, commissionCents: 4_500 }],
    payments: [{ id: 9, personId: 1, settlementId: 4, paidOn: '2026-12-22', amountCents: 10_500, method: 'pix', note: null, canceled: false }],
  }
  const html = show(SettlementReceiptPage, '/acertos/:id', '/acertos/4', { '/settlements/4': settlement, '/people/1/holding': holding.slice(0, 1) })
  expect(html).toContain('Vendeu 1, voltou 1')
  expect(html).toContain('Ana pagou (Pix)')
  expect(html).toContain('Desfazer só o pagamento')
})
