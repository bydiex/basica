import { randomUUID } from 'node:crypto'
import { spend } from '../auth/limits'
import { ApiError, nowIso, router, write } from '../lib/http'
import { photoUrl } from './catalog'

export const photoRoutes = router()

const MAX_BYTES = 2 * 1024 * 1024
/** Por pessoa, a cada 15 minutos. Dá para cadastrar com pressa e impede encher o disco. */
const MAX_SENT = 60

/** O tipo vem da assinatura do arquivo; o content-type enviado não é confiável. */
function imageMime(b: Buffer) {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

photoRoutes.post('/photos', async (c) => {
  const bytes = Buffer.from(await c.req.arrayBuffer())
  if (bytes.length > MAX_BYTES) throw new ApiError(413, 'too_big', 'A foto é grande demais. Escolha uma de até 2 MB.')
  const mime = imageMime(bytes)
  if (!mime) throw new ApiError(415, 'not_image', 'Este arquivo não é uma foto que dá para usar. Escolha uma imagem JPG, PNG ou WebP.')
  spend(c, `foto:${c.get('user').id}`, MAX_SENT)
  return c.json(write(c, (db) => {
    const id = randomUUID()
    db.prepare('INSERT INTO photos (id, mime, bytes, created_at) VALUES (?, ?, ?, ?)').run(id, mime, bytes, nowIso())
    return { id, url: photoUrl(id) }
  }))
})

photoRoutes.get('/photos/:id', (c) => {
  const photo = c.get('db').prepare('SELECT mime, bytes FROM photos WHERE id = ?').get(c.req.param('id')) as
    { mime: string; bytes: Uint8Array<ArrayBuffer> } | undefined
  if (!photo) throw new ApiError(404, 'not_found', 'Esta foto não foi encontrada.')
  return c.body(photo.bytes, 200, {
    'content-type': photo.mime, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=31536000, immutable',
  })
})
