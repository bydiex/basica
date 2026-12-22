import { lazy } from 'react'
import type { RouteObject } from 'react-router'

const AuthLayout = lazy(() => import('./AuthLayout'))
const LoginPage = lazy(() => import('./LoginPage'))
const SetupPage = lazy(() => import('./SetupPage'))
const InvitePage = lazy(() => import('./InvitePage'))
const NewPasswordPage = lazy(() => import('./NewPasswordPage'))
const DesktopApprovalPage = lazy(() => import('./DesktopApprovalPage'))

export const authRoutes: RouteObject[] = [{
  element: <AuthLayout />,
  children: [
    { path: '/entrar', element: <LoginPage /> },
    { path: '/primeiro-acesso', element: <SetupPage /> },
    { path: '/convite/:token', element: <InvitePage /> },
    { path: '/nova-senha/:token', element: <NewPasswordPage /> },
    { path: '/entrar-no-aplicativo', element: <DesktopApprovalPage /> },
  ],
}]
