// Handlers MSW dos 5 endpoints da API interna (spec 001), sobre a API simulada
// compartilhada com os E2E. Os testes trocam respostas pontuais com
// `server.use(...)` e o estado com `db.reset([...])`.
import { http, HttpResponse } from 'msw';

import { MockAgentsDb } from '../mock-api';

export const API = '/api';

export const db = new MockAgentsDb();

export const handlers = [
  http.all(`${API}/agents*`, async ({ request }) => {
    const url = new URL(request.url);
    const body =
      request.method === 'POST' || request.method === 'PATCH'
        ? ((await request.json()) as unknown)
        : undefined;
    const response = db.handle({
      method: request.method,
      path: url.pathname.replace(/^\/api/, ''),
      query: url.searchParams,
      body,
    });
    return response.body === undefined
      ? new HttpResponse(null, { status: response.status })
      : HttpResponse.json(response.body, { status: response.status });
  }),
];
