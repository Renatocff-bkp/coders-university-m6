import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { server } from '../test/msw/server';
import { ApiError, apiRequest } from './api-client';

describe('apiRequest', () => {
  it('usa /api como base e monta a query sem valores indefinidos', async () => {
    let seen = '';
    server.use(
      http.get('/api/things', ({ request }) => {
        seen = new URL(request.url).search;
        return HttpResponse.json({ ok: true });
      }),
    );
    await expect(
      apiRequest('/things', { query: { a: 1, b: undefined } }),
    ).resolves.toEqual({ ok: true });
    expect(seen).toBe('?a=1');
  });

  it('converte o 400 da API em ApiError com fieldErrors', async () => {
    server.use(
      http.post('/api/things', () =>
        HttpResponse.json(
          {
            statusCode: 400,
            error: 'Bad Request',
            message: ['expressão cron inválida'],
            issues: [
              {
                path: 'triggers.cron.expression',
                message: 'expressão cron inválida',
              },
            ],
          },
          { status: 400 },
        ),
      ),
    );
    const error = await apiRequest('/things', {
      method: 'POST',
      body: {},
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      message: 'expressão cron inválida',
      fieldErrors: [
        {
          path: 'triggers.cron.expression',
          message: 'expressão cron inválida',
        },
      ],
    });
  });

  it('usa mensagem padrão quando a resposta de erro não tem corpo JSON', async () => {
    server.use(
      http.get('/api/things', () => new HttpResponse('boom', { status: 502 })),
    );
    await expect(apiRequest('/things')).rejects.toMatchObject({
      status: 502,
      message: 'A API encontrou um erro interno.',
    });
  });

  it('marca falha de rede com status 0', async () => {
    server.use(http.get('/api/things', () => HttpResponse.error()));
    const error = (await apiRequest('/things').catch(
      (e: unknown) => e,
    )) as ApiError;
    expect(error.status).toBe(0);
    expect(error.isNetworkError).toBe(true);
  });

  it('devolve undefined no 204', async () => {
    server.use(
      http.delete(
        '/api/things/1',
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    await expect(
      apiRequest('/things/1', { method: 'DELETE' }),
    ).resolves.toBeUndefined();
  });
});
