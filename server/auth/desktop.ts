import { createHash, randomInt } from 'node:crypto'
import { z } from 'zod'
import { desktopCodeInput } from '../../shared/schemas'
import type { DesktopClaim, DesktopStart } from '../../shared/types'
import type { DB } from '../db/client'
import { ApiError, body, nowIso, recheckUser, router, type Ctx } from '../lib/http'
import { clientIp, spendIp } from './limits'
import { sameText } from './password'
import { hashToken, newToken, requireUser, startSession } from './session'

const MINUTES = 10
const MAX_WRONG = 5
const startInput = z.object({ challenge: z.string().regex(/^[\w-]{43}$/) })
const claimInput = z.object({ ticket: z.string().min(1).max(100), verifier: z.string().min(43).max(128) })

/**
 * O pedido que esta pessoa pode liberar. Só vale no mesmo endereço de internet do aplicativo:
 * sem isso, um link mandado de longe entregaria a conta de quem clicasse nele.
 */
function openTicket(c: Ctx, db: DB) {
  const row = db.prepare(`SELECT id, code, ip, wrong_codes AS wrong FROM desktop_logins
    WHERE ticket_hash = ? AND claimed_at IS NULL AND expires_at > ? AND (user_id IS NULL OR user_id = ?)`)
    .get(hashToken(c.req.param('ticket') ?? ''), nowIso(), c.get('user').id) as { id: number; code: string; ip: string; wrong: number } | undefined
  if (!row) throw new ApiError(410, 'ticket_expired', 'Este pedido não vale mais. Volte ao aplicativo e comece de novo.')
  if (row.ip !== clientIp(c)) throw new ApiError(403, 'other_place', 'Abra esta página no mesmo computador em que o aplicativo está aberto.')
  return row
}

export const desktopRoutes = router()

desktopRoutes.post('/desktop/start', async (c) => {
  spendIp(c, 'desktop-start', 20)
  const { challenge } = await body(c, startInput)
  const db = c.get('db')
  const now = nowIso()
  const start: DesktopStart = {
    ticket: newToken(), code: String(randomInt(10_000)).padStart(4, '0'), expiresAt: new Date(Date.now() + MINUTES * 60_000).toISOString(),
  }
  db.prepare('DELETE FROM desktop_logins WHERE expires_at < ?').run(now)
  db.prepare('INSERT INTO desktop_logins (ticket_hash, challenge, code, ip, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(hashToken(start.ticket), challenge, start.code, clientIp(c), now, start.expiresAt)
  return c.json(start)
})

// O aplicativo pergunta aqui de tempos em tempos. Ticket ou verifier errado, pedido já usado e outro endereço respondem igual: 'expired'.
desktopRoutes.post('/desktop/claim', async (c) => {
  const undo = spendIp(c, 'desktop-claim', 20)
  const { ticket, verifier } = await body(c, claimInput)
  const db = c.get('db')
  const answer = (status: DesktopClaim['status']) => c.json<DesktopClaim>({ status })
  const row = db.prepare(`SELECT d.id, d.user_id, u.active FROM desktop_logins d LEFT JOIN users u ON u.id = d.user_id
    WHERE d.ticket_hash = ? AND d.challenge = ? AND d.ip = ? AND d.claimed_at IS NULL AND d.expires_at > ?`)
    .get(hashToken(ticket), createHash('sha256').update(verifier).digest('base64url'), clientIp(c), nowIso()) as
    { id: number; user_id: number | null; active: number | null } | undefined
  if (!row || (row.user_id && !row.active)) return answer('expired')
  undo()
  if (!row.user_id) return answer('pending')
  db.prepare('UPDATE desktop_logins SET claimed_at = ? WHERE id = ?').run(nowIso(), row.id)
  startSession(c, row.user_id, 'desktop')
  return answer('ok')
})

// O código não vai na resposta: quem libera precisa estar vendo o aplicativo.
desktopRoutes.get('/desktop/:ticket', requireUser, (c) => {
  openTicket(c, c.get('db'))
  return c.json({ ok: true })
})

desktopRoutes.post('/desktop/:ticket/approve', requireUser, async (c) => {
  const { code } = await body(c, desktopCodeInput)
  const db = c.get('db')
  // O erro sai depois da transação: lançado lá dentro, ele desfaria a contagem.
  const left = db.transaction(() => {
    recheckUser(c)
    const { id, code: right, wrong } = openTicket(c, db)
    if (sameText(code, right)) {
      db.prepare('UPDATE desktop_logins SET user_id = ?, approved_at = ? WHERE id = ?').run(c.get('user').id, nowIso(), id)
      return null
    }
    const more = MAX_WRONG - wrong - 1
    if (more) db.prepare('UPDATE desktop_logins SET wrong_codes = wrong_codes + 1 WHERE id = ?').run(id)
    else db.prepare('DELETE FROM desktop_logins WHERE id = ?').run(id)
    return more
  }).immediate()
  if (left === 0) throw new ApiError(410, 'ticket_expired', 'Foram muitos códigos errados. Volte ao aplicativo e comece de novo.')
  if (left !== null) {
    const message = `O código não confere. Olhe de novo no aplicativo. ${left === 1 ? 'Falta 1 tentativa' : `Faltam ${left} tentativas`}.`
    throw new ApiError(400, 'bad_code', message, { code: message })
  }
  return c.json({ ok: true })
})
