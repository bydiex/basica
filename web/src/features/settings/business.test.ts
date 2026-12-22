import { expect, test } from 'vitest'
import { businessForm, toText } from './business'

const saved = { storeName: 'Básica', defaultCommissionBp: 1250, defaultDueDays: 30, defaultMinStock: 0 }

test('o que aparece na tela volta igual para a API', () => {
  expect(toText(saved)).toMatchObject({ defaultCommissionBp: '12,5', defaultMinStock: '0' })
  expect(businessForm.parse(toText(saved))).toEqual(saved)
})

test.each([['30', 3000], ['30%', 3000], [' 12.5 ', 1250], ['33,33', 3333], ['0', 0], ['100', 10_000]])('comissão %j', (text, bp) => {
  expect(businessForm.parse({ ...toText(saved), defaultCommissionBp: text }).defaultCommissionBp).toBe(bp)
})

test('campo vazio ou fora do limite explica o que escrever', () => {
  const r = businessForm.safeParse({ storeName: ' ', defaultCommissionBp: '101', defaultDueDays: '', defaultMinStock: '1,5' })
  expect(r.error?.issues.map((i) => [i.path[0], i.message])).toEqual([
    ['storeName', 'Escreva o nome do negócio.'],
    ['defaultCommissionBp', 'Escreva um número de 0 a 100.'],
    ['defaultDueDays', 'Escreva um número de 1 a 365.'],
    ['defaultMinStock', 'Escreva um número de 0 a 10 mil.'],
  ])
})
