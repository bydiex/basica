import { createReadStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { today } from '../../shared/dates'
import { settingsInput } from '../../shared/schemas'
import { requireOwner } from '../auth/session'
import { body, logActivity, router, write } from '../lib/http'
import { readSettings, saveSettings } from '../lib/settings'

export const settingsRoutes = router()

settingsRoutes.get('/settings', (c) => c.json(readSettings(c.get('db'))))

settingsRoutes.patch('/settings', async (c) => {
  requireOwner(c)
  const input = await body(c, settingsInput)
  return c.json(write(c, (db) => {
    saveSettings(db, input)
    logActivity(db, { userId: c.get('user').id, kind: 'settings.update', summary: 'Mudou os ajustes do negócio' })
    return readSettings(db)
  }))
})

settingsRoutes.get('/backup', async (c) => {
  requireOwner(c)
  const dir = await mkdtemp(join(tmpdir(), 'basica-copia-'))
  const discard = () => rm(dir, { recursive: true, force: true }).catch((e) => console.error('[backup] não apagou o temporário', e))
  try {
    const file = join(dir, 'copia.db')
    await c.get('db').backup(file)
    const stream = createReadStream(file)
    stream.once('close', discard)
    return c.body(Readable.toWeb(stream) as ReadableStream, 200, {
      'content-type': 'application/vnd.sqlite3', 'content-disposition': `attachment; filename="basica-${today()}.db"`,
    })
  } catch (e) {
    await discard()
    throw e
  }
})
