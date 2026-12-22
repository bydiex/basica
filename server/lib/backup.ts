import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { today } from '../../shared/dates'
import type { Config } from '../config'
import type { DB } from '../db/client'

const DAY = 86_400_000
const KEEP = 14

async function saveCopy(db: DB, dataDir: string, now: Date) {
  const dir = join(dataDir, 'backups')
  await mkdir(dir, { recursive: true })
  const file = join(dir, `basica-${today(now)}.db`)
  // Só troca a cópia do dia quando a nova está completa.
  await rm(`${file}.tmp`, { force: true })
  await db.backup(`${file}.tmp`)
  await rename(`${file}.tmp`, file)
  const copies = (await readdir(dir)).filter((f) => /^basica-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort()
  for (const old of copies.slice(0, -KEEP)) await rm(join(dir, old))
}

function cleanUp(db: DB, now: Date) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString()
  db.transaction(() => {
    db.prepare('DELETE FROM request_keys WHERE created_at < ?').run(ago(7))
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(ago(0))
    db.prepare('DELETE FROM desktop_logins WHERE expires_at < ?').run(ago(0))
    db.prepare(`DELETE FROM photos WHERE created_at < ?
                AND id NOT IN (SELECT photo_id FROM products WHERE photo_id IS NOT NULL)`).run(ago(1))
  }).immediate()
}

/** Um download interrompido por queda do servidor deixa a cópia inteira na pasta temporária. */
async function dropAbandonedDownloads(now: Date) {
  for (const f of await readdir(tmpdir())) {
    if (!f.startsWith('basica-copia-')) continue
    const dir = join(tmpdir(), f)
    if (now.getTime() - (await stat(dir)).mtimeMs > DAY / 24) await rm(dir, { recursive: true, force: true })
  }
}

/** Cópia do dia e limpeza. Uma falha fica no console e não impede a outra parte. */
export async function dailyRoutine(db: DB, dataDir: string, now = new Date()) {
  try { await saveCopy(db, dataDir, now) } catch (e) { console.error('[backup] a cópia de segurança falhou', e) }
  try { cleanUp(db, now) } catch (e) { console.error('[backup] a limpeza falhou', e) }
  try { await dropAbandonedDownloads(now) } catch (e) { console.error('[backup] a limpeza dos temporários falhou', e) }
}

export function startBackups(db: DB, config: Config): () => void {
  if (config.dbFile === ':memory:') return () => {}
  void dailyRoutine(db, config.dataDir)
  const timer = setInterval(() => void dailyRoutine(db, config.dataDir), DAY)
  timer.unref()
  return () => clearInterval(timer)
}
