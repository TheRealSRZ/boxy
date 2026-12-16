import { lazy, Suspense } from 'react'
import { createHashRouter, type RouteObject } from 'react-router'
import { Home } from '../pages/Home'
import { NotFound } from '../pages/NotFound'
import { Layout } from './Layout'
import { ToolRoute } from './ToolRoute'

const children: RouteObject[] = [
  { index: true, element: <Home /> },
  { path: ':toolId', element: <ToolRoute /> },
  { path: '*', element: <NotFound /> },
]

if (import.meta.env.DEV) {
  const ComponentsDemo = lazy(() => import('../pages/ComponentsDemo'))
  children.push({
    path: 'dev/components',
    element: (
      <Suspense>
        <ComponentsDemo />
      </Suspense>
    ),
  })
}

// Hash URLs (/boxy/#/pdf-tools) because GitHub Pages can't rewrite paths to index.html
export const router = createHashRouter([{ path: '/', element: <Layout />, children }])
