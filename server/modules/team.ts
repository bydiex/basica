import { z } from 'zod'
import { inviteInput } from '../../shared/schemas'
import type { CreatedInvite, PendingInvite, Team, TeamMember } from '../../shared/types'
import { hashToken, newToken, requireOwner, toUser, type UserRow } from '../auth/session'
import type { DB } from '../db/client'
import { ApiError, body, idParam, logActivity, notFound, nowIso, router, write } from '../lib/http'

const INVITE_DAYS = 7
const memberInput = z.object({ active: z.boolean().optional(), role: z.enum(['owner', 'member']).optional() })
const toMember = (r: UserRow): TeamMember => ({ ...toUser(r), active: !!r.active, lastLoginAt: r.last_login_at })
const findMember = (db: DB, id: number) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined
  if (!row) throw notFound('Este acesso')
  return row
}

export const teamRoutes = router()

teamRoutes.get('/team', (c) => {
  const db = c.get('db')
  const members = db.prepare('SELECT * FROM users ORDER BY active DESC, name COLLATE NOCASE').all() as UserRow[]
  const invites = db.prepare(`SELECT id, name, role, expires_at AS expiresAt FROM invites
    WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > ? ORDER BY id DESC`).all(nowIso()) as PendingInvite[]
  return c.json<Team>({ members: members.map(toMember), invites })
})

// Sem write(): ele guardaria a resposta, e o link do convite não pode ficar gravado.
teamRoutes.post('/team/invites', async (c) => {
  requireOwner(c)
  const { name, role } = await body(c, inviteInput)
  const db = c.get('db')
  const userId = c.get('user').id
  const token = newToken()
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString()
  const id = db.transaction(() => {
    const { lastInsertRowid } = db.prepare('INSERT INTO invites (token_hash, name, role, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(hashToken(token), name, role, userId, nowIso(), expiresAt)
    logActivity(db, { userId, kind: 'acesso', summary: `Convidou ${name} para usar o aplicativo` })
    return Number(lastInsertRowid)
  }).immediate()
  return c.json<CreatedInvite>({ id, name, role, expiresAt, url: `${c.get('config').publicUrl}/convite/${token}` })
})

teamRoutes.delete('/team/invites/:id', (c) => {
  requireOwner(c)
  const id = idParam(c)
  return c.json(write(c, (db) => {
    const name = db.prepare('UPDATE invites SET revoked_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL RETURNING name')
      .pluck().get(nowIso(), id) as string | undefined
    if (name === undefined) throw notFound('Este convite')
    logActivity(db, { userId: c.get('user').id, kind: 'acesso', summary: `Cancelou o convite de ${name}` })
    return { ok: true }
  }))
})

teamRoutes.patch('/team/:id', async (c) => {
  requireOwner(c)
  const id = idParam(c)
  const input = await body(c, memberInput)
  const userId = c.get('user').id
  if (id === userId) throw new ApiError(409, 'self', 'Você não pode mudar o seu próprio acesso. Peça para outra pessoa responsável.')
  return c.json(write(c, (db) => {
    const before = toMember(findMember(db, id))
    const { active, role } = { active: input.active ?? before.active, role: input.role ?? before.role }
    db.prepare('UPDATE users SET active = ?, role = ? WHERE id = ?').run(active ? 1 : 0, role, id)
    if (!db.prepare(`SELECT 1 FROM users WHERE role = 'owner' AND active = 1`).get())
      throw new ApiError(409, 'last_owner', 'Precisa ficar pelo menos uma pessoa responsável com acesso.')
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id)
    // Quem saiu não volta por um convite que criou antes.
    if (!active || role === 'member')
      db.prepare('UPDATE invites SET revoked_at = ? WHERE created_by = ? AND used_at IS NULL AND revoked_at IS NULL').run(nowIso(), id)
    const log = (summary: string) => logActivity(db, { userId, kind: 'acesso', summary })
    if (active !== before.active) log(`${active ? 'Religou' : 'Desligou'} o acesso de ${before.name}`)
    if (role !== before.role) log(role === 'owner' ? `Deixou ${before.name} responsável pelo negócio` : `${before.name} não é mais responsável pelo negócio`)
    return toMember(findMember(db, id))
  }))
})
