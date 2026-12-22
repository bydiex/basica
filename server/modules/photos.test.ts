import { beforeEach, expect, it } from 'vitest'
import { addUser, testApp } from '../testing'

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBPVP8 ')])

let t: ReturnType<typeof testApp>
let cookie: string
beforeEach(() => { t = testApp(); cookie = addUser(t.db, { email: 'filha@exemplo.test', role: 'member' }).cookie })

const send = (bytes: Buffer, type = 'image/png') =>
  t.app.request('/api/photos', { method: 'POST', headers: { cookie, 'content-type': type }, body: new Uint8Array(bytes) })

it('guarda e devolve com o tipo conferido pelos bytes', async () => {
  const ids = new Set<string>()
  for (const [bytes, mime] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [webp, 'image/webp']] as const) {
    const res = await send(bytes, 'text/html')
    expect(res.status).toBe(200)
    const { id, url } = await res.json()
    expect(url).toBe(`/api/photos/${id}`)
    ids.add(id)
    const got = await t.app.request(url, { headers: { cookie } })
    expect(got.headers.get('content-type')).toBe(mime)
    expect(got.headers.get('x-content-type-options')).toBe('nosniff')
    expect(got.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
    expect(Buffer.from(await got.arrayBuffer()).equals(bytes)).toBe(true)
  }
  expect(ids.size).toBe(3)
})

it('recusa o que não é foto, mesmo com content-type de foto', async () => {
  for (const bad of [Buffer.from('<svg onload=alert(1)>'), Buffer.from('GIF89a'), Buffer.from('RIFF1234WAVE'), Buffer.alloc(0)])
    expect((await send(bad)).status).toBe(415)
  expect(t.db.prepare('SELECT COUNT(*) FROM photos').pluck().get()).toBe(0)
})

it('recusa acima de 2 MB', async () => {
  expect((await send(Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]))).status).toBe(413)
})

it('exige sessão e responde 404 para foto que não existe', async () => {
  expect((await t.app.request('/api/photos/nada')).status).toBe(401)
  expect((await t.app.request('/api/photos/nada', { headers: { cookie } })).status).toBe(404)
})
