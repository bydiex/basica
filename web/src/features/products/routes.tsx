import { lazy } from 'react'
import type { RouteObject } from 'react-router'

const ProductsPage = lazy(() => import('./ProductsPage'))
const NewProductPage = lazy(() => import('./NewProductPage'))
const ProductPage = lazy(() => import('./ProductPage'))
const EditProductPage = lazy(() => import('./EditProductPage'))
const ArrivalsPage = lazy(() => import('./ArrivalsPage'))

export const productRoutes: RouteObject[] = [
  { path: '/produtos', element: <ProductsPage /> },
  { path: '/produtos/novo', element: <NewProductPage /> },
  { path: '/produtos/:id', element: <ProductPage /> },
  { path: '/produtos/:id/editar', element: <EditProductPage /> },
  { path: '/chegou', element: <ArrivalsPage /> },
]
