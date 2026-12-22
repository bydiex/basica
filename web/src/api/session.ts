import type { Me } from '@shared/types'
import { ApiFailure, queryClient, request, useApi } from './client'

/** null = ninguém entrou. undefined = ainda carregando. */
export function useMe() {
  const q = useApi<Me | null>('/auth/me', {
    queryFn: () => request<Me>('GET', '/auth/me').catch((e) => { if (e instanceof ApiFailure && e.status === 401) return null; throw e }),
    staleTime: 60_000,
  })
  return { me: q.data, error: q.error, retry: q.refetch }
}
/** Dentro das telas de trabalho sempre há alguém. */
export function useCurrent(): Me {
  const { me } = useMe()
  if (!me) throw new Error('useCurrent fora da área logada')
  return me
}
export async function signOut() {
  await request('POST', '/auth/logout')
  queryClient.clear()
  location.assign('/entrar')
}
