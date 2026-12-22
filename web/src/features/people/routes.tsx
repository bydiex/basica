import { lazy } from 'react'
import type { RouteObject } from 'react-router'

const PeoplePage = lazy(() => import('./PeoplePage'))
const PersonNewPage = lazy(() => import('./PersonFormPage').then((m) => ({ default: m.PersonNewPage })))
const PersonEditPage = lazy(() => import('./PersonFormPage').then((m) => ({ default: m.PersonEditPage })))
const PersonPage = lazy(() => import('./PersonPage'))
const SettlePage = lazy(() => import('./SettlePage'))
const DeliverPage = lazy(() => import('./DeliverPage'))
const DeliveryReceiptPage = lazy(() => import('./DeliveryReceiptPage'))
const SettlementReceiptPage = lazy(() => import('./SettlementReceiptPage'))

export const peopleRoutes: RouteObject[] = [
  { path: 'pessoas', element: <PeoplePage /> },
  { path: 'pessoas/nova', element: <PersonNewPage /> },
  { path: 'pessoas/:id', element: <PersonPage /> },
  { path: 'pessoas/:id/editar', element: <PersonEditPage /> },
  { path: 'pessoas/:id/acerto', element: <SettlePage /> },
  { path: 'entregar', element: <DeliverPage /> },
  { path: 'entregas/:id', element: <DeliveryReceiptPage /> },
  { path: 'acertos/:id', element: <SettlementReceiptPage /> },
]
