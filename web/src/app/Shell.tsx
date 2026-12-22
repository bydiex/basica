import { ChartColumn, House, Package, Receipt, Settings, Users } from 'lucide-react'
import { Suspense } from 'react'
import { Link, Navigate, NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router'
import { useMe } from '@/api/session'
import { Avatar, LoadError, LoadingList, LogoMark } from '@/ui'

const links = [
  { to: '/', label: 'Início', icon: House, end: true },
  { to: '/produtos', label: 'Produtos', icon: Package },
  { to: '/pessoas', label: 'Pessoas', icon: Users },
  { to: '/vendas', label: 'Vendas', icon: Receipt },
  { to: '/relatorios', label: 'Relatórios', icon: ChartColumn },
]

export function Shell() {
  const { me, error, retry } = useMe()
  const { pathname, search } = useLocation()
  if (me === null) return <Navigate to={`/entrar${pathname === '/' ? '' : `?voltar=${encodeURIComponent(pathname + search)}`}`} replace />
  if (error && !me) return <div className="page"><LoadError error={error} retry={retry} /></div>
  return (
    <div className="shell">
      <header className="topbar">
        <Link className="logo" to="/" aria-label="Básica, ir para o início"><LogoMark /><span>{me?.settings.storeName ?? 'Básica'}</span></Link>
        <span className="grow" />
        {me && <Link to="/ajustes" className="row gap-1" style={{ textDecoration: 'none', color: 'inherit', minHeight: 48 }} aria-label="Minha conta e ajustes"><span className="small" style={{ fontWeight: 600 }}>{me.user.name.split(' ')[0]}</span><Avatar id={me.user.id} name={me.user.name} url={me.user.avatarUrl} size={40} /></Link>}
      </header>
      <nav className="nav" aria-label="Principal">
        {links.map(({ to, label, icon: Icon, end }) => <NavLink key={to} to={to} end={end}><Icon aria-hidden /><span>{label}</span></NavLink>)}
        <span className="grow nav-secondary" />
        <NavLink to="/ajustes" className="nav-secondary"><Settings aria-hidden /><span>Ajustes</span></NavLink>
      </nav>
      <main className="main" id="conteudo">
        <Suspense fallback={<div className="page"><LoadingList /></div>}>{me ? <Outlet /> : <div className="page"><LoadingList /></div>}</Suspense>
      </main>
      <ScrollRestoration />
    </div>
  )
}
