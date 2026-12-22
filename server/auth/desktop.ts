import { createHash, randomInt } from 'node:crypto'
import { z } from 'zod'
import type { DesktopClaim, DesktopStart } from '../../shared/types'
import { ApiError, body, nowIso, router } from '../lib/http'
import { clientIp, spend } from './limits'
import { hashToken, newToken, requireUser, startSession } from './session'

const MINUTES = 10
const startInput = z.object({ challenge: z.string().regex(/^[\w-]{43}$/) })
const claimInput = z.object({ ticket: z.string().min(1).max(100), verifier: z.string().min(43).max(128) })

const expired = () => new ApiError(410, 'ticket_expired', 'Este pedido venceu. Volte ao aplicativo e comece de novo.')

export const desktopRoutes = router()

desktopRoutes.post('/desktop/start', async (c) => {
  spend(c, `desktop-start:${clientIp(c)}`, 20)
  const { challenge } = await body(c, startInput)
  const db = c.get('db')
  const now = nowIso()
  const start: DesktopStart = {
    ticket: newToken(), code: String(randomInt(10_000)).padStart(4, '0'), expiresAt: new Date(Date.now() + MINUTES * 60_000).toISOString(),
  }
  db.prepare('DELETE FROM desktop_logins WHERE expires_at < ?').run(now)
  db.prepare('INSERT INTO desktop_logins (ticket_hash, challenge, code, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(hashToken(start.ticket), challenge, start.code, now, start.expiresAt)
  return c.json(start)
})

// O aplicativo pergunta aqui de tempos em tempos. Ticket, verifier errado e pedido já usado respondem igual: 'expired'.
desktopRoutes.post('/desktop/claim', async (c) => {
  const undo = spend(c, `desktop-claim:${clientIp(c)}`, 20)
  const { ticket, verifier } = await body(c, claimInput)
  const db = c.get('db')
  const answer = (status: DesktopClaim['status']) => c.json<DesktopClaim>({ status })
  const row = db.prepare(`SELECT d.id, d.user_id, u.active FROM desktop_logins d LEFT JOIN users u ON u.id = d.user_id
    WHERE d.ticket_hash = ? AND d.challenge = ? AND d.claimed_at IS NULL AND d.expires_at > ?`)
    .get(hashToken(ticket), createHash('sha256').update(verifier).digest('base64url'), nowIso()) as
    { id: number; user_id: number | null; active: number | null } | undefined
  if (!row || (row.user_id && !row.active)) return answer('expired')
  undo()
  if (!row.user_id) return answer('pending')
  db.prepare('UPDATE desktop_logins SET claimed_at = ? WHERE id = ?').run(nowIso(), row.id)
  startSession(c, row.user_id, 'desktop')
  return answer('ok')
})

desktopRoutes.get('/desktop/:ticket', requireUser, (c) => {
  const code = c.get('db').prepare('SELECT code FROM desktop_logins WHERE ticket_hash = ? AND claimed_at IS NULL AND expires_at > ?')
    .pluck().get(hashToken(c.req.param('ticket')), nowIso()) as string | undefined
  if (!code) throw expired()
  return c.json({ code })
})

desktopRoutes.post('/desktop/:ticket/approve', requireUser, (c) => {
  const userId = c.get('user').id
  const { changes } = c.get('db').prepare(`UPDATE desktop_logins SET user_id = ?, approved_at = ?
    WHERE ticket_hash = ? AND claimed_at IS NULL AND expires_at > ? AND (user_id IS NULL OR user_id = ?)`)
    .run(userId, nowIso(), hashToken(c.req.param('ticket')), nowIso(), userId)
  if (!changes) throw expired()
  return c.json({ ok: true })
})
