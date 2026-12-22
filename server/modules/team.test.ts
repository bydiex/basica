import { describe, expect, it } from 'vitest'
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
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
    expect(both.find((r) => r.status === 409)!.body.error.code).toBe('last_owner')
    expect(db.prepare(`SELECT COUNT(*) FROM users WHERE role = 'owner' AND active = 1`).pluck().get()).toBe(1)
  })
})
