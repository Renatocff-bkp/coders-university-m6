import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { AppModule } from '../src/app.module.js';
import { setupInternalDocs } from '../src/internal-docs.js';

async function createApp(nodeEnv: string): Promise<INestApplication<App>> {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = moduleRef.createNestApplication<INestApplication<App>>();
    setupInternalDocs(app);
    await app.init();
    return app;
  } finally {
    process.env.NODE_ENV = previous;
  }
}

describe('Documentação interna (e2e)', () => {
  it('serve /internal/docs fora de produção com os endpoints internos', async () => {
    const app = await createApp('development');
    try {
      await request(app.getHttpServer()).get('/internal/docs').expect(200);
      const { body } = await request(app.getHttpServer())
        .get('/internal/docs-json')
        .expect(200);
      const operations = Object.entries(
        body.paths as Record<string, Record<string, unknown>>,
      ).flatMap(([path, methods]) =>
        Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`),
      );
      expect(operations.sort()).toEqual(
        [
          'DELETE /agents/{id}',
          'GET /agents',
          'GET /agents/{id}',
          'GET /agents/{id}/versions',
          'GET /agents/{id}/versions/{number}',
          'GET /agents/{id}/runs',
          'GET /agents/{id}/memories',
          'DELETE /agents/{id}/memories/{memoryId}',
          'GET /runs/{id}',
          'PATCH /agents/{id}',
          'POST /agents',
          'POST /agents/{id}/runs',
          'POST /runs/{id}/answers',
          'POST /runs/{id}/approval',
          // Base de conhecimento (spec 005)
          'GET /knowledge/collections',
          'POST /knowledge/collections',
          'GET /knowledge/collections/{id}',
          'PATCH /knowledge/collections/{id}',
          'DELETE /knowledge/collections/{id}',
          'GET /knowledge/collections/{id}/documents',
          'POST /knowledge/collections/{id}/documents/text',
          'POST /knowledge/collections/{id}/documents/files',
          'GET /knowledge/documents/{id}',
          'DELETE /knowledge/documents/{id}',
          'POST /knowledge/search',
          'GET /knowledge/status',
          'POST /knowledge/reindex',
        ].sort(),
      );
    } finally {
      await app.close();
    }
  });

  it('não serve /internal/docs em produção', async () => {
    const app = await createApp('production');
    try {
      await request(app.getHttpServer()).get('/internal/docs').expect(404);
    } finally {
      await app.close();
    }
  });
});
