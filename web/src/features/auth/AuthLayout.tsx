import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router'
import { LogoMark } from '@/ui'
import { AuthLoading } from './parts'
import { Waves } from './Waves'

const phrases = [
  ['/convite/', 'Que bom ter você por aqui.'],
  ['/nova-senha/', 'Um minuto e você está de volta.'],
  ['/primeiro-acesso', 'Tudo começa com o primeiro passo.'],
  ['/entrar-no-aplicativo', 'Falta só um toque.'],
] as const

export default function AuthLayout() {
  const { pathname } = useLocation()
  const phrase = phrases.find(([path]) => pathname.startsWith(path))?.[1] ?? 'Cada produto seu, sempre à vista.'
  return (
    <div className="auth">
      <header className="auth-panel">
        <Waves />
        <p className="auth-brand"><LogoMark size={44} />Básica</p>
        <p className="auth-phrase">{phrase}</p>
      </header>
      <main className="auth-main">
        <div className="auth-box"><Suspense fallback={<AuthLoading />}><Outlet /></Suspense></div>
      </main>
    </div>
  )
}
