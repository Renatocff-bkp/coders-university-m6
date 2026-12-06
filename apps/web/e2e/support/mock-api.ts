import type { Page, Request, Route } from '@playwright/test';

import type { Agent } from '../../src/features/agents/types';
import { MockAgentsDb, type MockResponse } from '../../src/test/mock-api';

export interface RecordedRequest {
  method: string;
  path: string;
  body?: unknown;
}

type Override = (request: Request) => MockResponse | undefined;

/**
 * Intercepta `/api/**` no navegador com a mesma API simulada dos testes de
 * componente. Registra as requisições para os testes inspecionarem os corpos.
 */
export async function mockApi(page: Page, agents?: Agent[]) {
  const db = new MockAgentsDb(agents);
  const requests: RecordedRequest[] = [];
  const overrides: Override[] = [];
  let offline = false;

  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, '');
    const body = request.postData()
      ? (JSON.parse(request.postData() ?? '') as unknown)
      : undefined;
    requests.push({ method: request.method(), path, body });

    if (offline) {
      await route.abort('connectionrefused');
      return;
    }
    for (const override of overrides) {
      const response = override(request);
      if (response) {
        await fulfill(route, response);
        return;
      }
    }
    await fulfill(
      route,
      db.handle({
        method: request.method(),
        path,
        query: url.searchParams,
        body,
      }),
    );
  });

  return {
    db,
    requests,
    /** Respostas pontuais (a primeira que devolver algo vence). */
    override(fn: Override) {
      overrides.unshift(fn);
    },
    setOffline(value: boolean) {
      offline = value;
    },
  };
}

async function fulfill(route: Route, response: MockResponse) {
  await route.fulfill({
    status: response.status,
    contentType: 'application/json',
    body: response.body === undefined ? '' : JSON.stringify(response.body),
  });
}
