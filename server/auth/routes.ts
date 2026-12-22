import { acceptInviteInput, changePasswordInput, loginInput, profileInput, setupInput } from '../../shared/schemas'
import type { AuthConfig, InviteInfo } from '../../shared/types'
import { ApiError, body, logActivity, router, signedOut, write } from '../lib/http'
import { readSettings } from '../lib/settings'
import { acceptInvite, createAccount, inactiveMessage, needsSetup, openInvite, readMe, setupCodeOk } from './accounts'
import { desktopRoutes } from './desktop'
import { googleRoutes } from './google'
import { clientIp, spend, spendIp } from './limits'
import { hashPassword, verifyPassword } from './password'
import { passwordLinkRoutes } from './passwordLink'
import { endOtherSessions, endSession, requireUser, startSession, type UserRow } from './session'

// As rotas sem sessão usam a transação direto: write() precisa de alguém logado.
export const authRoutes = router()

authRoutes.get('/config', (c) => c.json<AuthConfig>({ google: !!c.get('config').google, needsSetup: needsSetup(c.get('db')) }))
authRoutes.get('/me', requireUser, (c) => c.json(readMe(c, c.get('user').id)))

authRoutes.post('/setup', async (c) => {
  const undo = spendIp(c, 'setup', 10)
  const { code, name, email, password } = await body(c, setupInput)
  const db = c.get('db')
  const config = c.get('config')
  const taken = () => { if (!needsSetup(db)) throw new ApiError(409, 'setup_done', 'O primeiro acesso já foi feito. Entre com seu e-mail e senha.') }
  taken()
  if (config.production && !config.setupCode) throw new ApiError(403, 'setup_closed', 'O primeiro acesso ainda não foi liberado. Fale com quem instalou o aplicativo.')
  if (!setupCodeOk(config, code)) {
    const message = 'O código do primeiro acesso não confere. Abra de novo o link que você recebeu.'
    throw new ApiError(403, 'bad_code', message, { code: message })
  }
  const passwordHash = await hashPassword(password)
  const id = db.transaction(() => { taken(); return createAccount(db, { name, email, role: 'owner', passwordHash }) }).immediate()
  undo()
  startSession(c, id)
  return c.json(readMe(c, id))
})

authRoutes.post('/login', async (c) => {
  const undoIp = spendIp(c, 'login', 30)
  const { email, password } = await body(c, loginInput)
  // Errar de um lugar não tranca a pessoa nos outros; o teto por e-mail segura quem tenta de muitos lugares.
  const undoHere = spend(c, `login:${email} ${clientIp(c)}`, 10)
  const undoEmail = spend(c, `login:${email}`, 100)
  const find = () => c.get('db').prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined
  const stored = find()?.password_hash
  const right = await verifyPassword(password, stored)
  // Lê de novo: enquanto a senha era conferida, ela pode ter sido trocada ou o acesso desligado.
  const user = find()
  if (!right || !user || user.password_hash !== stored)
    throw new ApiError(401, 'bad_login', 'O e-mail ou a senha não conferem. Veja se digitou certo e tente de novo.')
  undoIp()
  undoHere()
  undoEmail()
  if (!user.active) throw new ApiError(403, 'inactive', inactiveMessage)
  startSession(c, user.id)
  return c.json(readMe(c, user.id))
})

authRoutes.post('/logout', (c) => { endSession(c); return c.json({ ok: true }) })

authRoutes.patch('/me', requireUser, async (c) => {
  const { name } = await body(c, profileInput)
  const { id } = c.get('user')
  write(c, (db) => {
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, id)
    logActivity(db, { userId: id, kind: 'acesso', summary: `Mudou o próprio nome para ${name}` })
  })
  return c.json(readMe(c, id))
})

authRoutes.post('/password', requireUser, async (c) => {
  const { current, next } = await body(c, changePasswordInput)
  const { id } = c.get('user')
  const undo = spend(c, `password:${id}`, 10)
  const stored = c.get('db').prepare('SELECT password_hash FROM users WHERE id = ?').pluck().get(id) as string | null
  if (stored && !(await verifyPassword(current ?? '', stored))) {
    const message = 'A senha atual não confere.'
    throw new ApiError(400, 'bad_password', message, { current: message })
  }
  undo()
  const hash = await hashPassword(next)
  write(c, (db) => {
    if (!db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash IS ?').run(hash, id, stored).changes) throw signedOut()
    db.prepare('DELETE FROM password_links WHERE user_id = ?').run(id)
    endOtherSessions(c, id)
    logActivity(db, { userId: id, kind: 'acesso', summary: stored ? 'Trocou a própria senha' : 'Criou uma senha' })
  })
  return c.json({ ok: true })
})

authRoutes.get('/invite/:token', (c) => {
  const db = c.get('db')
  const invite = openInvite(db, c.req.param('token'))
  return c.json<InviteInfo>({ name: invite.name, storeName: readSettings(db).storeName, invitedBy: invite.invited_by })
})

authRoutes.post('/invite/:token', async (c) => {
  const undo = spendIp(c, 'invite', 20)
  const { name, email, password } = await body(c, acceptInviteInput)
  const db = c.get('db')
  const token = c.req.param('token')
  openInvite(db, token)
  const passwordHash = await hashPassword(password)
  const id = db.transaction(() => acceptInvite(db, openInvite(db, token), { name, email, passwordHash })).immediate()
  undo()
  startSession(c, id)
  return c.json(readMe(c, id))
})

authRoutes.route('/', desktopRoutes)
authRoutes.route('/', passwordLinkRoutes)
authRoutes.route('/', googleRoutes())
