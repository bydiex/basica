import type { RouteObject } from 'react-router'
import { authRoutes } from '@/features/auth/routes'
import { homeRoutes } from '@/features/home/routes'
import { peopleRoutes } from '@/features/people/routes'
import { productRoutes } from '@/features/products/routes'
import { reportRoutes } from '@/features/reports/routes'
import { salesRoutes } from '@/features/sales/routes'
import { settingsRoutes } from '@/features/settings/routes'
import { NotFound, RouteError } from './fallbacks'
import { Shell } from './Shell'

export const routes: RouteObject[] = [
  { errorElement: <RouteError />, children: authRoutes },
  {
    element: <Shell />,
    errorElement: <RouteError />,
    children: [{
      errorElement: <RouteError />,
      children: [...homeRoutes, ...productRoutes, ...peopleRoutes, ...salesRoutes, ...reportRoutes, ...settingsRoutes, { path: '*', element: <NotFound /> }],
    }],
  },
]
