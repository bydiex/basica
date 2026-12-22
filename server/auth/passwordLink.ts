import { newPasswordInput } from '../../shared/schemas'
import type { PasswordLinkInfo } from '../../shared/types'
import type { DB } from '../db/client'
import { ApiError, body, logActivity, nowIso, router } from '../lib/http'
import { readMe } from './accounts'
import { spendIp } from './limits'
import { hashPassword } from './password'
import { endSessions, hashToken, newToken, startSession } from './session'

const HOURS = 24

/** Devolve o token, que só existe no link. Cada pessoa tem um link por vez: gerar outro troca o anterior. */
export function createPasswordLink(db: DB, userId: number, createdBy: number) {
  const token = newToken()
  db.prepare('REPLACE INTO password_links (user_id, token_hash, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(userId, hashToken(token), createdBy, nowIso(), new Date(Date.now() + HOURS * 3_600_000).toISOString())
  return token
}

function openLink(db: DB, token: string) {
  const user = db.prepare(`SELECT u.id, u.name FROM password_links l JOIN users u ON u.id = l.user_id
    WHERE l.token_hash = ? AND l.expires_at > ? AND u.active = 1`).get(hashToken(token), nowIso()) as { id: number; name: string } | undefined
  if (!user) throw new ApiError(410, 'link_gone', 'Este link não vale mais. Peça outro para quem é responsável pelo negócio.')
  return user
}

export const passwordLinkRoutes = router()

passwordLinkRoutes.get('/password-link/:token', (c) => {
  const undo = spendIp(c, 'password-link', 20)
  const { name } = openLink(c.get('db'), c.req.param('token'))
  undo()
  return c.json<PasswordLinkInfo>({ name })
})

passwordLinkRoutes.post('/password-link/:token', async (c) => {
  const undo = spendIp(c, 'password-link', 20)
  const { password } = await body(c, newPasswordInput)
  const db = c.get('db')
  const token = c.req.param('token')
  openLink(db, token)
  const passwordHash = await hashPassword(password)
  const id = db.transaction(() => {
    const user = openLink(db, token)
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, user.id)
    db.prepare('DELETE FROM password_links WHERE user_id = ?').run(user.id)
    endSessions(db, user.id)
    logActivity(db, { userId: user.id, kind: 'acesso', summary: 'Criou uma senha nova pelo link' })
    return user.id
  }).immediate()
  undo()
  startSession(c, id)
  return c.json(readMe(c, id))
})
