import { lazy } from 'react'
import type { RouteObject } from 'react-router'

const SalesPage = lazy(() => import('./SalesPage'))
const SellPage = lazy(() => import('./SellPage'))

export const salesRoutes: RouteObject[] = [
  { path: '/vendas', element: <SalesPage /> },
  { path: '/vender', element: <SellPage /> },
]
