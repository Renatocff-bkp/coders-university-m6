import { createBrowserRouter, redirect, type RouteObject } from 'react-router';

import { AgentDetailPage } from '@/features/agents/pages/agent-detail-page';
import { AgentsListPage } from '@/features/agents/pages/agents-list-page';

import { AppLayout } from './layout';
import { PageFallback } from './page-fallback';
import { NotFoundPage } from './not-found-page';
import { RouteError } from './route-error';

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, loader: () => redirect('/agents') },
      {
        path: 'agents',
        children: [
          { index: true, element: <AgentsListPage /> },
          {
            path: 'new',
            lazy: async () => {
              const { AgentCreatePage } =
                await import('@/features/agents/pages/agent-create-page');
              return { Component: AgentCreatePage };
            },
            HydrateFallback: PageFallback,
          },
          { path: ':id', element: <AgentDetailPage /> },
          {
            path: ':id/edit',
            lazy: async () => {
              const { AgentEditPage } =
                await import('@/features/agents/pages/agent-edit-page');
              return { Component: AgentEditPage };
            },
            HydrateFallback: PageFallback,
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
