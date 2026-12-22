/** Dinheiro é sempre inteiro em centavos. Comissão é inteiro em pontos-base (3000 = 30%). */
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export const formatMoney = (cents: number) => brl.format(cents / 100)

/** Versão curta para cartões e gráficos: R$ 1,2 mil */
export function formatMoneyShort(cents: number) {
  if (Math.abs(cents) < 1_000_000) return formatMoney(cents)
  return `R$ ${new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(cents / 100)}`
}

/** "1.234,56", "1234,5", "R$ 12" ou "12.50" -> centavos. Devolve null quando não é um valor. */
export function parseMoney(input: string): number | null {
  const raw = input.replace(/[R$\s\u00a0]/g, '')
  if (!raw) return null
  const normalized = raw.includes(',')
    ? raw.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(raw) ? raw.replace(/\./g, '') : raw
  if (!/^\d+(\.\d{0,2})?$/.test(normalized)) return null
  return Math.round(Number(normalized) * 100)
}

export const formatPercent = (bp: number) =>
  `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(bp / 100)}%`

export const plural = (n: number, one: string, many: string) =>
  `${new Intl.NumberFormat('pt-BR').format(n)} ${n === 1 ? one : many}`
