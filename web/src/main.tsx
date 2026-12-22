import '@fontsource-variable/figtree'
import '@fontsource/poppins/latin-600.css'
import '@fontsource/poppins/latin-ext-600.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/ui.css'
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { queryClient } from './api/client'
import { routes } from './app/routes'
import { Toaster } from './ui'

const router = createBrowserRouter(routes)
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={null}><RouterProvider router={router} /></Suspense>
      <Toaster />
    </QueryClientProvider>
  </StrictMode>,
)
