import { useState } from 'react'
import { QueryClient, useMutation, useQuery, type UseQueryOptions } from '@tanstack/react-query'
import type { ApiErrorBody } from '@shared/types'

export class ApiFailure extends Error {
  constructor(public status: number, public code: string, message: string, public fields: Record<string, string> = {}) {
    super(message)
    this.name = 'ApiFailure'
  }
}

const offline = 'Sem conexão com a internet. Confira e tente de novo.'

export async function request<T>(method: string, path: string, data?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const raw = data instanceof Blob
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method, headers: { ...(data === undefined ? {} : { 'content-type': raw ? data.type : 'application/json' }), ...headers },
      body: data === undefined ? undefined : raw ? data : JSON.stringify(data),
    })
  } catch { throw new ApiFailure(0, 'offline', offline) }
  const text = await res.text()
  let json: unknown = null
  try { json = text ? JSON.parse(text) : null } catch { /* resposta que não é da API */ }
  if (!res.ok) {
    const e = (json as ApiErrorBody | null)?.error
    // A sessão acabou no meio do uso: reler quem está aqui leva para a tela de entrar.
    if (res.status === 401 && !path.startsWith('/auth/')) void queryClient.invalidateQueries({ queryKey: ['/auth/me'] })
    throw new ApiFailure(res.status, e?.code ?? 'unavailable', e?.message ?? 'O aplicativo está fora do ar por um instante. Tente de novo.', e?.fields)
  }
  return json as T
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000, refetchOnWindowFocus: true,
      retry: (n, e) => n < 2 && !(e instanceof ApiFailure && e.status >= 400 && e.status < 500),
    },
    mutations: { retry: false },
  },
})

/** Lê da API. A chave é o próprio endereço: useApi<Product[]>('/products') */
export function useApi<T>(path: string | null, options: Partial<UseQueryOptions<T, ApiFailure>> = {}) {
  return useQuery<T, ApiFailure>({ queryKey: [path], queryFn: () => request<T>('GET', path!), enabled: path !== null, ...options })
}

/**
 * Grava na API e depois atualiza tudo que está na tela.
 *   const save = useSave<Product, In<typeof createProductInput>>('POST', '/products')
 *   await save.mutateAsync(dados)
 * Repetir a mesma gravação depois de falha de rede não duplica: a chave só muda quando dá certo, os dados mudam,
 * a tela é aberta de novo ou passam 10 minutos. Assim uma segunda venda igual, feita depois, é gravada.
 */
export function useSave<T, V = void>(method: 'POST' | 'PATCH' | 'DELETE', path: string | ((v: V) => string), toBody: (v: V) => unknown = (v) => v) {
  const [pendingKeys] = useState(() => new Map<string, { key: string; until: number }>())
  return useMutation<T, ApiFailure, V>({
    mutationFn: async (v) => {
      const url = typeof path === 'function' ? path(v) : path
      const payload = toBody(v)
      const fingerprint = `${method} ${url} ${JSON.stringify(payload) ?? ''}`
      const pending = pendingKeys.get(fingerprint)
      const key = pending && pending.until > Date.now() ? pending.key : crypto.randomUUID()
      pendingKeys.set(fingerprint, { key, until: Date.now() + 10 * 60_000 })
      try {
        const result = await request<T>(method, url, payload, { 'idempotency-key': key })
        pendingKeys.delete(fingerprint)
        return result
      } catch (e) {
        if (e instanceof ApiFailure && e.status >= 400 && e.status < 500) pendingKeys.delete(fingerprint)
        throw e
      }
    },
    onSuccess: () => queryClient.invalidateQueries(),
  })
}
