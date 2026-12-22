import { lazy } from 'react'
import type { RouteObject } from 'react-router'

const SettingsPage = lazy(() => import('./SettingsPage'))
const TeamPage = lazy(() => import('./TeamPage'))
const AccountPage = lazy(() => import('./AccountPage'))

export const settingsRoutes: RouteObject[] = [
  { path: '/ajustes', element: <SettingsPage /> },
  { path: '/ajustes/pessoas-com-acesso', element: <TeamPage /> },
  { path: '/ajustes/conta', element: <AccountPage /> },
]
