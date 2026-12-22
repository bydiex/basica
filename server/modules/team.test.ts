import { describe, expect, it } from 'vitest'
import { slowSend } from '../auth/testing'
import { addUser, testApp } from '../testing'

const withMember = () => {
  const t = testApp()
  const ana = addUser(t.db, { name: 'Ana', email: 'ana@exemplo.test', role: 'member' })
  const as = (cookie: string) => (method: string, path: string, body?: unknown) => t.api(method, path, body, { cookie })
  return { ...t, ana, as }
}

describe('pessoas com acesso', () => {
  it('lista gente e convites, sem o link', async () => {
    const { api } = withMember()
    const { status, body: created } = await api('POST', '/team/invites', { name: 'Bia', role: 'owner' })
    expect(status).toBe(200)
    const { body } = await api('GET', '/team')
    expect(body.members.map((m: { name: string }) => m.name)).toEqual(['Ana', 'Dona'])
    expect(body.members[0]).toMatchObject({ active: true, role: 'member', lastLoginAt: null })
    const { url: _url, ...invite } = created
    expect(body.invites).toEqual([invite])
    expect((await api('DELETE', `/team/invites/${created.id}`)).status).toBe(200)
    expect((await api('DELETE', `/team/invites/${created.id}`)).status).toBe(404)
    expect((await api('GET', '/team')).body.invites).toEqual([])
  })

  it('quem não é responsável só olha', async () => {
    const { api, ana, as, userId } = withMember()
    const invite = (await api('POST', '/team/invites', { name: 'Bia' })).body
    const member = as(ana.cookie)
    expect((await member('GET', '/team')).status).toBe(200)
    for (const [method, path, body] of [
      ['POST', '/team/invites', { name: 'Caio', role: 'owner' }], ['DELETE', `/team/invites/${invite.id}`, undefined],
      ['PATCH', `/team/${ana.id}`, { role: 'owner' }], ['PATCH', `/team/${userId}`, { active: false }],
    ] as const) expect((await member(method, path, body)).status).toBe(403)
  })

  it('desligar encerra as sessões e os convites da pessoa', async () => {
    const { api, ana, as, db } = withMember()
    await api('PATCH', `/team/${ana.id}`, { role: 'owner' })
    expect((await as(ana.cookie)('POST', '/team/invites', { name: 'Volta' })).status).toBe(200)
    expect((await api('PATCH', `/team/${ana.id}`, { active: false })).body).toMatchObject({ active: false, role: 'owner' })
    expect((await as(ana.cookie)('GET', '/team')).status).toBe(401)
    expect(db.prepare('SELECT COUNT(*) FROM sessions WHERE user_id = ?').pluck().get(ana.id)).toBe(0)
    expect((await api('GET', '/team')).body.invites).toEqual([])
    expect((await api('PATCH', `/team/${ana.id}`, { active: true })).body.active).toBe(true)
    expect((await as(ana.cookie)('GET', '/team')).status).toBe(401)
  })

  it('ninguém muda o próprio acesso e sempre sobra uma pessoa responsável', async () => {
    const { api, ana, as, userId, db } = withMember()
    expect((await api('PATCH', `/team/${userId}`, { active: false })).body.error.code).toBe('self')
    expect((await api('PATCH', `/team/${userId}`, { role: 'member' })).body.error.code).toBe('self')
    await api('PATCH', `/team/${ana.id}`, { role: 'owner' })
    const both = await Promise.all([api('PATCH', `/team/${ana.id}`, { role: 'member' }), as(ana.cookie)('PATCH', `/team/${userId}`, { active: false })])
    expect(both.map((r) => r.status).sort()).toEqual([200, 403])
    expect(db.prepare(`SELECT COUNT(*) FROM users WHERE role = 'owner' AND active = 1`).pluck().get()).toBe(1)
  })

  it('perder o acesso ou deixar de ser responsável no meio do envio não grava', async () => {
    const { app, db, api, ana, userId } = withMember()
    const invite = (await api('POST', '/team/invites', { name: 'Bia' })).body
    const count = (table: string) => db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get()
    const before = [count('invites'), count('password_links'), count('activity')]
    for (const [change, status] of [['active = 0', 401], [`role = 'member'`, 403]] as const)
      for (const [method, path, body] of [
        ['POST', '/team/invites', { name: 'Caio', role: 'owner' }], ['POST', `/team/${userId}/password-link`, undefined],
        ['PATCH', `/team/${userId}`, { role: 'member' }], ['DELETE', `/team/invites/${invite.id}`, undefined],
      ] as const) {
        db.prepare(`UPDATE users SET active = 1, role = 'owner' WHERE id = ?`).run(ana.id)
        const res = await slowSend(app, {
          cookie: ana.cookie, method, path, body, headers: { 'idempotency-key': `${change} ${path}` },
          meanwhile: () => { db.prepare(`UPDATE users SET ${change} WHERE id = ?`).run(ana.id) },
        })
        expect([method, path, res.status]).toEqual([method, path, status])
      }
    expect([count('invites'), count('password_links'), count('activity')]).toEqual(before)
    expect(db.prepare('SELECT role FROM users WHERE id = ?').pluck().get(userId)).toBe('owner')
    expect(db.prepare('SELECT revoked_at FROM invites WHERE id = ?').pluck().get(invite.id)).toBeNull()
  })

  it('desligar derruba o pedido do aplicativo já liberado, e religar não traz de volta', async () => {
    const { api, ana, db } = withMember()
    db.prepare(`INSERT INTO desktop_logins (ticket_hash, challenge, code, user_id, created_at, expires_at) VALUES ('t', 'c', '1234', ?, '2026-01-01', '2999-01-01')`).run(ana.id)
    await api('PATCH', `/team/${ana.id}`, { active: false })
    await api('PATCH', `/team/${ana.id}`, { active: true })
    expect(db.prepare('SELECT COUNT(*) FROM desktop_logins').pluck().get()).toBe(0)
  })
})
