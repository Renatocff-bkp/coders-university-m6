// E2E das versões de agente (spec 002, CA1–CA5). Precisam do Postgres do
// projeto no ar: `bun run infra:up`. Rodam no banco `<nome>_test`.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { AppModule } from '../src/app.module.js';
import {
  DATABASE,
  type Database,
} from '../src/shared/database/database.module.js';
import { restoreProviderKeys, useProviderKeys } from './provider-keys.js';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

const payload = {
  name: 'Resumidor',
  instructions: 'Resuma.',
  model: 'anthropic/claude-haiku-5-5',
};

describe('Agent versions (e2e)', () => {
  let app: INestApplication<App>;
  let db: Database;

  const http = () => request(app.getHttpServer());
  const createAgent = async () => {
    const { body } = await http().post('/agents').send(payload).expect(201);
    return body as { id: string; currentVersion: number };
  };
  const countVersions = async (agentId: string) => {
    const result = await db.execute<{ total: number }>(
      sql`select count(*)::int as total from agent_versions where agent_id = ${agentId}`,
    );
    return result.rows[0].total;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = app.get<Database>(DATABASE);
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE agents CASCADE`);
    useProviderKeys();
  });

  afterAll(async () => {
    restoreProviderKeys();
    await app.close();
  });

  it('CA1: agente novo nasce na v1, listada como atual', async () => {
    const agent = await createAgent();
    expect(agent.currentVersion).toBe(1);

    const { body } = await http().get(`/agents/${agent.id}`).expect(200);
    expect(body.currentVersion).toBe(1);

    const list = await http().get(`/agents/${agent.id}/versions`).expect(200);
    expect(list.body).toEqual({
      items: [
        {
          number: 1,
          model: payload.model,
          tools: [],
          temperature: null,
          executionMode: 'loop',
          knowledgeCollectionIds: [],
          requiresApproval: false,
          current: true,
          createdAt: expect.any(String),
        },
      ],
      total: 1,
      limit: 20,
      offset: 0,
    });
  });

  it('CA2: mudar as instruções cria a v2 e a v1 continua legível', async () => {
    const agent = await createAgent();

    const { body } = await http()
      .patch(`/agents/${agent.id}`)
      .send({ instructions: 'Resuma em tópicos.' })
      .expect(200);
    expect(body.currentVersion).toBe(2);
    expect(body.instructions).toBe('Resuma em tópicos.');

    const v1 = await http().get(`/agents/${agent.id}/versions/1`).expect(200);
    expect(v1.body).toMatchObject({
      number: 1,
      instructions: 'Resuma.',
      model: payload.model,
      current: false,
    });
    const v2 = await http().get(`/agents/${agent.id}/versions/2`).expect(200);
    expect(v2.body).toMatchObject({ number: 2, current: true });

    const list = await http().get(`/agents/${agent.id}/versions`).expect(200);
    expect(list.body.items.map((v: { number: number }) => v.number)).toEqual([
      2, 1,
    ]);
  });

  it('mudar só o modelo também cria versão', async () => {
    const agent = await createAgent();
    const { body } = await http()
      .patch(`/agents/${agent.id}`)
      .send({ model: 'anthropic/claude-sonnet-5-5' })
      .expect(200);
    expect(body.currentVersion).toBe(2);
  });

  it('CA3: nome, triggers ou os mesmos valores não criam versão', async () => {
    const agent = await createAgent();
    await http()
      .patch(`/agents/${agent.id}`)
      .send({ instructions: 'Outra.' })
      .expect(200);

    for (const change of [
      { name: 'Novo nome' },
      { triggers: { endpoint: { enabled: false } } },
      { instructions: ' Outra. ', model: payload.model },
    ]) {
      const { body } = await http()
        .patch(`/agents/${agent.id}`)
        .send(change)
        .expect(200);
      expect(body.currentVersion).toBe(2);
    }
    expect(await countVersions(agent.id)).toBe(2);
  });

  it('CA4: PATCHs concorrentes criam as versões 2 e 3, sem repetir', async () => {
    const agent = await createAgent();

    const responses = await Promise.all(
      ['Primeira edição.', 'Segunda edição.'].map((instructions) =>
        http().patch(`/agents/${agent.id}`).send({ instructions }),
      ),
    );

    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    expect(
      responses.map((r) => r.body.currentVersion).sort((a, b) => a - b),
    ).toEqual([2, 3]);
    const list = await http().get(`/agents/${agent.id}/versions`).expect(200);
    expect(list.body.items.map((v: { number: number }) => v.number)).toEqual([
      3, 2, 1,
    ]);
  });

  it('versões ficam legíveis com o agente arquivado', async () => {
    const agent = await createAgent();
    await http().delete(`/agents/${agent.id}`).expect(204);
    await http().get(`/agents/${agent.id}/versions`).expect(200);
    await http().get(`/agents/${agent.id}/versions/1`).expect(200);
  });

  it('404 para agente ou versão inexistente e 400 para número inválido', async () => {
    const agent = await createAgent();
    await http().get(`/agents/${MISSING_ID}/versions`).expect(404);
    await http().get(`/agents/${MISSING_ID}/versions/1`).expect(404);
    const { body } = await http()
      .get(`/agents/${agent.id}/versions/9`)
      .expect(404);
    expect(body.message).toBe('Versão não encontrada');
    await http().get(`/agents/${agent.id}/versions/0`).expect(400);
    await http().get(`/agents/${agent.id}/versions/abc`).expect(400);
    await http().get(`/agents/${agent.id}/versions?limit=101`).expect(400);
  });

  it('CA5: o contrato de GET /agents/:id mantém os campos da 001 (+ tools, objetivo, temperatura e modo)', async () => {
    const agent = await createAgent();
    const { body } = await http().get(`/agents/${agent.id}`).expect(200);
    expect(Object.keys(body).sort()).toEqual(
      [
        'id',
        'name',
        'description',
        'status',
        'instructions',
        'model',
        'triggers',
        'createdAt',
        'updatedAt',
        'archivedAt',
        'currentVersion',
        'runnable',
        'tools',
        'objective',
        'temperature',
        'executionMode',
        'knowledgeCollectionIds',
        'requiresApproval',
        'memory',
      ].sort(),
    );
  });
});
