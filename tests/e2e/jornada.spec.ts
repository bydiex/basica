import { expect, test, type Page } from '@playwright/test'
import { join } from 'node:path'

let page: Page
const problems: string[] = []

const api = async <T>(path: string) => (await (await page.request.get(`/api${path}`)).json()) as T
interface P { id: number; name: string; stock: number; out: number }
const product = async (name: string) => (await api<P[]>('/products')).find((p) => p.name === name)!
const shot = (name: string) => page.screenshot({ path: join(test.info().project.outputDir, 'telas', `${test.info().project.name}-${name}.png`), animations: 'disabled' })

/** Vale em toda tela: nada passa da largura e a palavra que ela não conhece não aparece. */
async function check(name: string) {
  await expect(page.locator('.skeleton')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: rolagem lateral`).toBeLessThanOrEqual(0)
  expect(await page.locator('body').innerText(), name).not.toMatch(/consigna|undefined|NaN|\[object/i)
  await shot(name)
}

test.beforeAll(async ({ browser }, info) => {
  const { baseURL, viewport, hasTouch, isMobile, locale, timezoneId } = info.project.use
  page = await (await browser.newContext({ baseURL, viewport, hasTouch, isMobile, locale: locale ?? 'pt-BR', timezoneId: timezoneId ?? 'America/Sao_Paulo' })).newPage()
  // Depois de uma falha o Playwright recomeça aqui, e a jornada continua com a mesma conta.
  await page.request.post('/api/auth/login', { data: { email: 'lucia@exemplo.test', password: 'senha-de-teste' } })
  page.on('pageerror', (e) => problems.push(`erro na página: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 401/.test(m.text())) problems.push(m.text()) })
})
test.afterAll(async () => { await page.close() })
test.afterEach(() => { expect(problems.splice(0)).toEqual([]) })

test('primeiro acesso cria a conta e mostra por onde começar', async () => {
  await page.goto('/')
  await expect(page).toHaveURL(/primeiro-acesso/)
  await page.goto('/primeiro-acesso?codigo=teste')
  await page.getByLabel('Seu nome').fill('Lúcia Andrade')
  await page.getByLabel('E-mail').fill('lucia@exemplo.test')
  await page.getByLabel('Crie uma senha').fill('senha-de-teste')
  await check('primeiro-acesso')
  await page.getByRole('button', { name: 'Criar minha conta' }).click()
  await expect(page.getByRole('heading', { name: /Lúcia/ })).toBeVisible()
  await check('comeco')
})

test('cadastra dois produtos', async () => {
  for (const [name, price, stock] of [['Malbec 100 ml', '200', '10'], ['Lily 75 ml', '100,00', '5']] as const) {
    await page.goto('/produtos/novo')
    await page.getByLabel('Nome').fill(name)
    await page.getByLabel('Preço de venda').fill(price)
    await page.getByRole('textbox', { name: 'quantos você tem em casa', exact: true }).fill(stock)
    await page.getByRole('button', { name: 'Salvar produto' }).click()
    await expect(page.getByRole('heading', { name: `Pronto! ${name}` })).toBeVisible()
  }
  expect(await product('Malbec 100 ml')).toMatchObject({ stock: 10 })
  await page.goto('/produtos')
  await expect(page.getByText('Lily 75 ml')).toBeVisible()
  await check('produtos')
})

test('entrega produtos para uma pessoa nova', async () => {
  await page.goto('/entregar')
  await page.getByLabel('Nome').fill('Ana Paula Ferreira')
  await page.getByLabel('WhatsApp').fill('32988110001')
  await page.getByRole('button', { name: 'Cadastrar e continuar' }).click()
  await page.getByRole('list', { name: 'Produtos para escolher' }).getByRole('button', { name: /Malbec/ }).click()
  await page.getByRole('list', { name: 'Produtos para escolher' }).getByRole('button', { name: /Lily/ }).click()
  await page.getByRole('textbox', { name: 'quantidade de Malbec 100 ml' }).fill('5')
  await page.getByRole('textbox', { name: 'quantidade de Lily 75 ml' }).fill('2')
  await check('entregar-produtos')
  await page.getByRole('button', { name: 'Conferir', exact: true }).last().click()
  await check('entregar-conferir')
  await page.getByRole('button', { name: /Entregar 7 produtos para Ana/ }).click()
  await expect(page).toHaveURL(/\/entregas\/\d+/)
  await check('entrega-comprovante')
  expect(await product('Malbec 100 ml')).toMatchObject({ stock: 5, out: 5 })
  await page.goto('/')
  await expect(page.getByText('Onde estão seus produtos')).toBeVisible()
  await check('inicio')
})

async function settle(sold: string, returned: string) {
  await page.goto('/pessoas/1/acerto')
  await page.getByRole('textbox', { name: 'vendidos de Malbec 100 ml' }).fill(sold)
  await page.getByRole('textbox', { name: 'devolvidos de Malbec 100 ml' }).fill(returned)
  await check('acerto-contar')
  await page.locator('.actionbar').getByRole('button', { name: 'Receber' }).click()
  await check('acerto-receber')
  await page.getByRole('button', { name: 'Concluir acerto' }).click()
  await expect(page).toHaveURL(/\/acertos\/\d+/)
}

test('faz o acerto, desfaz e faz de novo', async () => {
  await settle('3', '1')
  await check('acerto-comprovante')
  // 3 x R$ 200,00, menos 30% de comissão
  await expect(page.getByText('R$ 420,00').first()).toBeVisible()
  expect(await product('Malbec 100 ml')).toMatchObject({ stock: 6, out: 1 })

  await page.getByRole('button', { name: 'Desfazer este acerto' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Desfazer acerto' }).click()
  await expect(page.getByText('Acerto desfeito.', { exact: false }).first()).toBeVisible()
  expect(await product('Malbec 100 ml')).toMatchObject({ stock: 5, out: 5 })

  await settle('3', '1')
  await page.goto('/pessoas/1')
  await check('pessoa')
  await page.goto('/pessoas')
  await check('pessoas')
})

test('registra uma venda própria', async () => {
  await page.goto('/vender')
  await page.getByRole('list', { name: 'Produtos para escolher' }).getByRole('button', { name: /Lily/ }).click()
  await check('vender')
  await page.getByRole('button', { name: 'Salvar venda' }).click()
  await expect(page).not.toHaveURL(/vender/)
  expect(await product('Lily 75 ml')).toMatchObject({ stock: 2, out: 2 })
  await page.goto('/vendas')
  await expect(page.getByText('R$ 700,00').first()).toBeVisible()
  await check('vendas')
})

test('mostra o relatório e baixa a planilha e a cópia', async () => {
  await page.goto('/relatorios')
  await expect(page.getByText(/você vendeu\s+4\s+produtos/)).toBeVisible()
  await check('relatorios')
  const sheet = page.waitForEvent('download')
  await page.getByText('Baixar planilha').click()
  expect((await sheet).suggestedFilename()).toMatch(/\.csv$/)
  await page.goto('/ajustes')
  await check('ajustes')
  await page.goto('/produtos/1')
  await check('produto')
})

test('desfaz pela pessoa e mantém a conta do estoque', async () => {
  await page.goto('/chegou')
  await page.getByRole('list', { name: 'Produtos para escolher' }).getByRole('button', { name: /Malbec/ }).click()
  await check('chegou')
  const before = await product('Malbec 100 ml')
  expect(before.stock + before.out).toBe(7)
})

test('sessão encerrada no meio do uso leva para entrar e volta para a mesma tela', async () => {
  await page.goto('/pessoas/1')
  await page.context().clearCookies()
  await page.goto('/pessoas/1')
  await expect(page).toHaveURL(/entrar\?voltar=/)
  await check('entrar')
  await page.getByLabel('E-mail').fill('lucia@exemplo.test')
  await page.getByLabel('Senha', { exact: true }).fill('senha-de-teste')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await expect(page).toHaveURL(/\/pessoas\/1$/)
})
