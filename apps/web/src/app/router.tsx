import { createBrowserRouter, redirect, type RouteObject } from 'react-router';

import {
  AgentConfigTab,
  AgentDetailLayout,
} from '@/features/agents/pages/agent-detail-page';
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
          {
            path: ':id',
            element: <AgentDetailLayout />,
            children: [
              { index: true, element: <AgentConfigTab /> },
              {
                path: 'runs',
                lazy: async () => {
                  const { AgentRunsTab } =
                    await import('@/features/agents/pages/agent-runs-tab');
                  return { Component: AgentRunsTab };
                },
                HydrateFallback: PageFallback,
              },
              {
                path: 'versions',
                lazy: async () => {
                  const { AgentVersionsTab } =
                    await import('@/features/agents/pages/agent-versions-tab');
                  return { Component: AgentVersionsTab };
                },
                HydrateFallback: PageFallback,
              },
              {
                path: 'memory',
                lazy: async () => {
                  const { AgentMemoryTab } =
                    await import('@/features/memory/components/memory-tab');
                  return { Component: AgentMemoryTab };
                },
                HydrateFallback: PageFallback,
              },
            ],
          },
          {
            path: ':id/versions/:number',
            lazy: async () => {
              const { AgentVersionPage } =
                await import('@/features/agents/pages/agent-version-page');
              return { Component: AgentVersionPage };
            },
            HydrateFallback: PageFallback,
          },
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
      {
        path: 'rag',
        children: [
          {
            index: true,
            lazy: async () => {
              const { CollectionsPage } =
                await import('@/features/knowledge/pages/collections-page');
              return { Component: CollectionsPage };
            },
            HydrateFallback: PageFallback,
          },
          {
            path: ':collectionId',
            lazy: async () => {
              const { CollectionPage } =
                await import('@/features/knowledge/pages/collection-page');
              return { Component: CollectionPage };
            },
            HydrateFallback: PageFallback,
          },
        ],
      },
      {
        path: 'runs/:id',
        lazy: async () => {
          const { RunPage } = await import('@/features/runs/pages/run-page');
          return { Component: RunPage };
        },
        HydrateFallback: PageFallback,
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
