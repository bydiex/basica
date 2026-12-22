import { describe, expect, it } from 'vitest'
import { fold } from '@shared/text'
import { dayTitle, momentTitle } from './days'
import { moveSentence } from './moves'
import { byCode, searchProducts } from './search'

const say = (kind: Parameters<typeof moveSentence>[0]['kind'], qty: number, personName: string | null = null) => moveSentence({ kind, qty, personName })

describe('histórico em frases', () => {
  it('concorda no singular e no plural', () => {
    expect(say('entrada', 10)).toBe('Chegaram 10')
    expect(say('entrada', 1)).toBe('Chegou 1')
    expect(say('entrega', -3, 'Ana')).toBe('Entregou 3 para Ana')
    expect(say('devolucao', 2, 'Ana')).toBe('Voltaram 2 de Ana')
    expect(say('perda', -1)).toBe('Estragou ou sumiu 1')
    expect(say('ajuste', -2)).toBe('Contagem corrigida: 2 a menos')
    expect(say('inicial', 1200)).toBe('Começou com 1.200 em casa')
  })
  it('explica o que foi desfeito pelo sentido e pela pessoa', () => {
    expect(say('cancelamento', 3, 'Ana')).toBe('Entrega para Ana desfeita: voltaram 3 para casa')
    expect(say('cancelamento', -1, 'Ana')).toBe('Acerto de Ana desfeito: saiu 1 de casa')
    expect(say('cancelamento', 1)).toBe('Venda minha desfeita: voltou 1 para casa')
  })
})

describe('dias', () => {
  it('fala hoje, ontem e o ano só quando é outro', () => {
    expect(dayTitle('2026-12-22', '2026-12-22')).toBe('Hoje')
    expect(dayTitle('2026-12-21', '2026-12-22')).toBe('Ontem')
    expect(dayTitle('2026-12-12', '2026-12-22')).toBe('12 de dezembro')
    expect(dayTitle('2025-12-12', '2026-12-22')).toBe('12 de dezembro de 2025')
  })
  it('usa a hora de Minas', () => expect(momentTitle('2020-01-02T01:30:00.000Z')).toBe('1 de janeiro de 2020, 22:30'))
})

describe('busca', () => {
  const products = [
    { name: 'Água de Colônia', brand: 'Natura', category: 'Perfume', code: '789100' },
    { name: 'Creme', brand: 'Avon', category: null, code: null },
  ]
  const names = (q: string) => searchProducts(products, q).map((p) => p.name)
  it('não liga para acento, maiúscula nem ordem das palavras', () => {
    expect(fold(' ÁGUA ')).toBe('agua')
    expect(names('agua')).toEqual(['Água de Colônia'])
    expect(names('natura AGUA')).toEqual(['Água de Colônia'])
    expect(names('')).toHaveLength(2)
    expect(names('agua avon')).toEqual([])
  })
  it('acha pelo código inteiro', () => {
    expect(byCode(products, '789100')?.name).toBe('Água de Colônia')
    expect(byCode(products, '789')).toBeUndefined()
    expect(byCode(products, '')).toBeUndefined()
  })
})
