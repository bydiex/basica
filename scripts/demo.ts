/**
 * Banco de demonstração com 6 meses de movimento, criado pela própria API.
 *   npx tsx scripts/demo.ts            cria data/demo/basica.db
 *   DATA_DIR=data/demo npm run dev     abre com ele (demo@exemplo.test / demonstracao)
 */
import { existsSync, rmSync } from 'node:fs'
import { addDays, today } from '../shared/dates'
import { createApp } from '../server/app'
import { loadConfig } from '../server/config'
import { openDb } from '../server/db/client'

const dir = 'data/demo'
if (existsSync(dir)) rmSync(dir, { recursive: true })
const config = loadConfig({ DATA_DIR: dir })
const db = openDb(config.dbFile)
const app = createApp(db, config)

let cookie = ''
async function call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await app.request(`/api${path}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie
  const json = await res.json()
  if (!res.ok) throw new Error(`${method} ${path}: ${JSON.stringify(json)}`)
  return json as T
}

let seed = 7
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
const int = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1))
const pick = <T>(list: T[], n: number) => [...list].sort(() => rnd() - 0.5).slice(0, n)

await call('POST', '/auth/setup', { code: 'demo', name: 'Lúcia Andrade', email: 'demo@exemplo.test', password: 'demonstracao' })

const catalog: [string, string, string, number, number][] = [
  ['Lily Eau de Parfum 75 ml', 'O Boticário', 'Perfumes', 17990, 28990], ['Malbec Tradicional 100 ml', 'O Boticário', 'Perfumes', 12490, 19990],
  ['Essencial Oud Masculino 100 ml', 'Natura', 'Perfumes', 15900, 25490], ['Kaiak Clássico 100 ml', 'Natura', 'Perfumes', 9900, 16490],
  ['Luna Radiante 75 ml', 'Natura', 'Perfumes', 9500, 15990], ['Far Away 50 ml', 'Avon', 'Perfumes', 5200, 8990],
  ['Creme Tododia Ameixa e Flor de Baunilha 400 ml', 'Natura', 'Cremes', 3900, 6990], ['Nativa SPA Quinoa 400 ml', 'O Boticário', 'Cremes', 4100, 7490],
  ['Body Splash Cuide-se Bem 200 ml', 'O Boticário', 'Cremes', 3300, 5990], ['Batom Matte Vermelho', 'Eudora', 'Maquiagem', 1900, 3990],
  ['Máscara de Cílios Volume', 'Eudora', 'Maquiagem', 2700, 5490], ['Kit Sabonetes Ekos', 'Natura', 'Sabonetes', 2100, 3790],
  ['Desodorante Colônia Humor 75 ml', 'Natura', 'Perfumes', 7200, 11990], ['Óleo Corporal Sève 200 ml', 'Natura', 'Cremes', 4600, 8290],
]
const products: { id: number }[] = []
for (const [name, brand, category, costCents, priceCents] of catalog)
  products.push(await call('POST', '/products', { name, brand, category, costCents, priceCents, minStock: 3, initialStock: int(26, 44) }))

const people: { id: number }[] = []
for (const [name, phone, city, commissionBp] of [
  ['Ana Paula Ferreira', '32988110001', 'Ubá', 3000], ['Rosângela Lima', '32988110002', 'Visconde do Rio Branco', 3000], ['Marta Siqueira', '32988110003', 'Ubá', 2500],
  ['Cida do Salão', '32988110004', 'Ubá', 3500], ['Josiane Teixeira', '32988110005', 'Tocantins', 3000], ['Beatriz Moura', '32988110006', 'Rodeiro', 3000], ['Vânia Prado', null, 'Ubá', 2500],
] as const) people.push(await call('POST', '/people', { name, phone, city, commissionBp }))

const now = today()
for (let back = 175; back > 0; back -= int(6, 10)) {
  const day = addDays(now, -back)
  const person = people[int(0, people.length - 2)]!
  const stock = await call<{ id: number; stock: number }[]>('GET', '/products')
  const items = pick(stock.filter((p) => p.stock > 3), int(2, 5)).map((p) => ({ productId: p.id, qty: int(1, 3) }))
  if (items.length) await call('POST', '/deliveries', { personId: person.id, deliveredOn: day, dueOn: addDays(day, 30), items })
  const settleDay = addDays(day, int(3, 5))
  const other = people[int(0, people.length - 2)]!
  if (settleDay < now) {
    const holding = await call<{ product: { id: number }; qty: number; since: string }[]>('GET', `/people/${other.id}/holding`)
    const lines = holding.filter((h) => h.since <= settleDay).map((h) => { const sold = int(0, h.qty); return { productId: h.product.id, sold, returned: rnd() < 0.2 ? h.qty - sold : 0 } })
    if (lines.some((l) => l.sold + l.returned > 0)) {
      const done = await call<{ id: number; netCents: number }>('POST', '/settlements', { personId: other.id, settledOn: settleDay, lines })
      if (done.netCents > 0) await call('POST', '/payments', { personId: other.id, paidOn: settleDay, method: rnd() < 0.7 ? 'pix' : 'dinheiro', amountCents: rnd() < 0.75 ? done.netCents : Math.round(done.netCents / 2) })
    }
  }
  if (rnd() < 0.4) {
    const p = stock.filter((x) => x.stock > 6)[0]
    if (p) await call('POST', '/direct-sales', { soldOn: day, method: 'pix', customerName: rnd() < 0.5 ? 'Vizinha do 201' : null, items: [{ productId: p.id, qty: 1 }] })
  }
}
await call('POST', `/products/${products[1]!.id}/stock`, { kind: 'perda', qty: 1, note: 'Vidro quebrou' })

const drift = db.prepare('SELECT p.name FROM products p WHERE p.stock <> (SELECT COALESCE(SUM(qty), 0) FROM stock_moves WHERE product_id = p.id)').all()
if (drift.length) throw new Error(`Estoque não bate: ${JSON.stringify(drift)}`)
db.close()
console.log('Pronto: data/demo/basica.db')
