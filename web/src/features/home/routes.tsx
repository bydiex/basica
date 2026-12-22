import { lazy } from 'react'
import type { RouteObject } from 'react-router'

const HomePage = lazy(() => import('./HomePage'))

export const homeRoutes: RouteObject[] = [{ path: '/', element: <HomePage /> }]
