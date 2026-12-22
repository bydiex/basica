import type { testApp } from '../testing'

/** Navegador de teste: começa sem sessão e guarda os cookies que recebe. */
export function visitor(app: { request: ReturnType<typeof testApp>['app']['request'] }) {
  const jar = new Map<string, string>()
  const send = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(`/api${path}`, {
      method, headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    for (const line of res.headers.getSetCookie()) {
      const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(line) ?? []
      if (value) jar.set(name, value)
      else jar.delete(name)
    }
    return res
  }
  const api = async (...args: Parameters<typeof send>): Promise<{ status: number; body: any }> => {
    const res = await send(...args)
    return { status: res.status, body: await res.json() }
  }
  return { jar, send, api }
}
