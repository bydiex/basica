import type { Me, Role } from '../../shared/types'
import type { Config } from '../config'
import type { DB } from '../db/client'
import { ApiError, logActivity, nowIso, type Ctx } from '../lib/http'
import { readSettings } from '../lib/settings'
import { sameText } from './password'
import { hashToken, toUser, type UserRow } from './session'

export const inactiveMessage = 'Seu acesso está desligado. Fale com quem é responsável pelo negócio.'

export function readMe(c: Ctx, userId: number): Me {
  const db = c.get('db')
  return { user: toUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow), settings: readSettings(db) }
}

export const needsSetup = (db: DB) => !db.prepare('SELECT 1 FROM users LIMIT 1').get()
export const setupCodeOk = (config: Config, code: string | undefined) =>
  !!code && (config.setupCode ? sameText(code, config.setupCode) : !config.production)

export interface NewAccount {
  name: string; email: string; role: Role
  passwordHash?: string; googleSub?: string; avatarUrl?: string | null
}
/** Chame dentro de uma transação. */
export function createAccount(db: DB, a: NewAccount) {
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(a.email)) {
    const message = 'Já existe uma conta com este e-mail. Entre com ela ou use outro e-mail.'
    throw new ApiError(409, 'email_taken', message, { email: message })
  }
  const id = Number(db.prepare('INSERT INTO users (name, email, role, password_hash, google_sub, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(a.name, a.email, a.role, a.passwordHash ?? null, a.googleSub ?? null, a.avatarUrl ?? null, nowIso()).lastInsertRowid)
  logActivity(db, { userId: id, kind: 'acesso', summary: 'Começou a usar o aplicativo' })
  return id
}

export interface InviteRow { id: number; name: string; role: Role; invited_by: string }
export function findInvite(db: DB, token: string) {
  return db.prepare(`SELECT i.id, i.name, i.role, u.name AS invited_by FROM invites i JOIN users u ON u.id = i.created_by
    WHERE i.token_hash = ? AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ?`).get(hashToken(token), nowIso()) as InviteRow | undefined
}
export function openInvite(db: DB, token: string) {
  const invite = findInvite(db, token)
  if (!invite) throw new ApiError(410, 'invite_gone', 'Este convite não vale mais. Peça um novo para quem convidou você.')
  return invite
}
/** Cria a conta com o papel do convite e gasta o convite. Chame dentro de uma transação, junto com a busca do convite. */
export function acceptInvite(db: DB, invite: InviteRow, a: Omit<NewAccount, 'role'>) {
  const id = createAccount(db, { ...a, role: invite.role })
  db.prepare('UPDATE invites SET used_at = ?, used_by = ? WHERE id = ?').run(nowIso(), id, invite.id)
  return id
}
