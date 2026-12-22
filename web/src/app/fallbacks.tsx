import { Compass, TriangleAlert } from 'lucide-react'
import { useRouteError } from 'react-router'
import { Button, Empty, LinkButton } from '@/ui'

export const NotFound = () => <div className="page"><Empty icon={Compass} title="Esta página não existe" action={<LinkButton to="/">Ir para o início</LinkButton>}>O endereço pode ter mudado.</Empty></div>

export function RouteError() {
  const error = useRouteError()
  // Depois de uma atualização, uma tela antiga pode pedir um arquivo que não existe mais.
  const stale = error instanceof Error && /dynamically imported module|module script|Failed to fetch/i.test(error.message)
  console.error(error)
  return <div className="page"><Empty icon={TriangleAlert} title={stale ? 'O aplicativo foi atualizado' : 'Algo deu errado nesta tela'} action={<Button onClick={() => location.reload()}>{stale ? 'Abrir a versão nova' : 'Tentar de novo'}</Button>}>{stale ? 'Falta só abrir de novo.' : 'O que você já salvou está guardado.'}</Empty></div>
}
