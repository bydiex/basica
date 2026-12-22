import type { testApp } from '../testing'

/**
 * Pedido em que o corpo só chega depois de `meanwhile`, com a pessoa já conferida:
 * é o que acontece quando o envio demora e o acesso muda no caminho.
 */
export async function slowSend(app: { request: ReturnType<typeof testApp>['app']['request'] }, o: {
  cookie: string; method?: string; path: string; body?: unknown; headers?: Record<string, string>; meanwhile: () => void
}): Promise<{ status: number; body: any }> {
  const bytes = new TextEncoder().encode(JSON.stringify(o.body ?? {}))
  let sent = false
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) { o.meanwhile(); sent = true; controller.enqueue(bytes); controller.close() },
  }, { highWaterMark: 0 })
  const res = await app.request(`/api${o.path}`, {
    method: o.method ?? 'POST', body: stream, duplex: 'half',
    headers: { cookie: o.cookie, 'content-type': 'application/json', 'content-length': String(bytes.length), ...o.headers },
  } as RequestInit)
  if (!sent) throw new Error('o corpo nem foi lido')
  return { status: res.status, body: await res.json() }
}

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
