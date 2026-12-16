// Handlers MSW da API interna (specs 001 e 002), sobre a API simulada
// compartilhada com os E2E. Os testes trocam respostas pontuais com
// `server.use(...)` e o estado com `db.reset([...])`.
import { http, HttpResponse } from 'msw';

import { MockAgentsDb } from '../mock-api';
import { parseMultipartFiles } from '../multipart';

export const API = '/api';

export const db = new MockAgentsDb();

/** JSON, ou `{ files }` com nome e tamanho num envio multipart. */
async function readBody(request: Request): Promise<unknown> {
  if (request.method !== 'POST' && request.method !== 'PATCH') return undefined;
  const type = request.headers.get('content-type') ?? '';
  if (type.startsWith('multipart/form-data')) {
    // `formData()` falha com o File do jsdom: lê o corpo cru.
    const bytes = new Uint8Array(await request.arrayBuffer());
    const latin1 = Array.from(bytes, (byte) => String.fromCharCode(byte)).join(
      '',
    );
    return { files: parseMultipartFiles(type, latin1) };
  }
  const text = await request.text();
  return text ? (JSON.parse(text) as unknown) : undefined;
}

export const handlers = [
  http.all(`${API}/*`, async ({ request }) => {
    const url = new URL(request.url);
    const body = await readBody(request);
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
