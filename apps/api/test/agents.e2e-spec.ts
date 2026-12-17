// E2E dos endpoints internos de agentes. Precisam do Postgres do projeto no ar:
// `bun run infra:up`. Rodam no banco `<nome>_test` (test/global-setup.e2e.ts).
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { AppModule } from '../src/app.module.js';
import { Mastra } from '@mastra/core/mastra';

import { AgentsRepository } from '../src/modules/agents/agents.repository.js';
import { AgentsService } from '../src/modules/agents/agents.service.js';
import {
  DATABASE,
  type Database,
} from '../src/shared/database/database.module.js';
import { restoreProviderKeys, useProviderKeys } from './provider-keys.js';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

const validPayload = {
  name: 'Resumidor de PRs',
  description: 'Resume pull requests abertos',
  instructions: 'Você é um assistente que resume PRs.',
  model: 'anthropic/claude-sonnet-5-5',
  triggers: {
    endpoint: { enabled: true },
    cron: {
      enabled: true,
      expression: '0 9 * * 1-5',
      timezone: 'America/Sao_Paulo',
    },
  },
};

const minimalPayload = {
  name: 'Resumidor',
  instructions: 'Resuma.',
  model: 'anthropic/claude-haiku-5-5',
};

const noAgentTrigger = { enabled: false, targetAgentId: null, target: null };

describe('Agents (e2e)', () => {
  let app: INestApplication<App>;
  let db: Database;

  const http = () => request(app.getHttpServer());
  const create = (body: object) => http().post('/agents').send(body);
  const countRows = async (table: 'agents' | 'agent_configs') => {
    const result = await db.execute<{ total: number }>(
      sql.raw(`select count(*)::int as total from ${table}`),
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

  describe('POST /agents', () => {
    it('CA1: cria e devolve o agente completo', async () => {
      const { body } = await create(validPayload).expect(201);

      expect(body).toEqual({
        id: expect.any(String),
        name: validPayload.name,
        description: validPayload.description,
        status: 'active',
        instructions: validPayload.instructions,
        model: validPayload.model,
        currentVersion: 1,
        tools: [],
        objective: '',
        temperature: null,
        executionMode: 'loop',
        knowledgeCollectionIds: [],
        requiresApproval: false,
        memory: { enabled: true },
        runnable: { manual: true, reason: null },
        triggers: { ...validPayload.triggers, agent: noAgentTrigger },
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
        archivedAt: null,
      });
      expect(await countRows('agents')).toBe(1);
      expect(await countRows('agent_configs')).toBe(1);
    });

    it('CA2: aplica os padrões de triggers', async () => {
      const { body } = await create(minimalPayload).expect(201);
      expect(body.description).toBe('');
      expect(body.triggers).toEqual({
        endpoint: { enabled: true },
        cron: { enabled: false, expression: null, timezone: 'UTC' },
        agent: noAgentTrigger,
      });
    });

    it.each([
      ['cron habilitado sem expressão', { enabled: true }],
      ['expressão inválida', { enabled: true, expression: '61 * * * *' }],
      [
        'timezone inválida',
        { enabled: true, expression: '0 9 * * *', timezone: 'Marte/Olympus' },
      ],
    ])('CA4: responde 400 com %s e não grava', async (_, cron) => {
      await create({ ...minimalPayload, triggers: { cron } }).expect(400);
      expect(await countRows('agents')).toBe(0);
    });

    it.each([
      ['modelo fora da lista', { model: 'openai/gpt-4o' }],
      ['nome vazio', { name: '   ' }],
      ['nome com 101 caracteres', { name: 'a'.repeat(101) }],
      ['campo desconhecido', { triggers: { webhook: { enabled: true } } }],
      ['description nula', { description: null }],
    ])('CA5: responde 400 com %s', async (_, override) => {
      await create({ ...minimalPayload, ...override }).expect(400);
    });

    it('CA6: nome único entre ativos, sem diferenciar caixa e espaços', async () => {
      const first = await create({ ...minimalPayload, name: 'Resumidor' });
      await create({ ...minimalPayload, name: ' resumidor ' }).expect(409);

      await http().delete(`/agents/${first.body.id}`).expect(204);
      const { body } = await create({
        ...minimalPayload,
        name: ' resumidor ',
      }).expect(201);
      expect(body.name).toBe('resumidor');
    });

    it('CA15: rejeita expressão de 6 campos', async () => {
      await create({
        ...minimalPayload,
        triggers: { cron: { enabled: true, expression: '0 0 9 * * 1' } },
      }).expect(400);
    });

    it('CA16: aceita modelo da lista e rejeita o que não está nela', async () => {
      await create({ ...minimalPayload, model: 'openai/gpt-5.6-luna' }).expect(
        201,
      );
      await create({
        ...minimalPayload,
        name: 'Outro',
        model: 'openai/gpt-4o',
      }).expect(400);
    });

    it('CA19: criações simultâneas com o mesmo nome dão um 201 e um 409', async () => {
      const responses = await Promise.all([
        create(minimalPayload),
        create(minimalPayload),
      ]);
      expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        201, 409,
      ]);
      expect(await countRows('agents')).toBe(1);
    });

    it('CA21: 400 traz issues com o caminho do campo', async () => {
      const { body } = await create({
        ...minimalPayload,
        triggers: { cron: { enabled: true, expression: '61 * * * *' } },
      }).expect(400);
      expect(body).toMatchObject({
        statusCode: 400,
        error: 'Bad Request',
        message: ['triggers.cron.expression: expressão cron inválida'],
        issues: [
          {
            path: 'triggers.cron.expression',
            message: 'expressão cron inválida',
          },
        ],
      });
    });

    it('CA21: campo desconhecido aponta para a própria chave', async () => {
      const { body } = await create({
        ...minimalPayload,
        triggers: { webhook: {} },
      }).expect(400);
      expect(body.issues).toEqual([
        { path: 'triggers.webhook', message: 'campo desconhecido' },
      ]);
    });
  });

  describe('GET /agents', () => {
    it('CA7: filtra por status e pagina', async () => {
      const ids: string[] = [];
      for (const name of ['A', 'B', 'C']) {
        const { body } = await create({ ...minimalPayload, name });
        ids.push(body.id);
      }
      await http().delete(`/agents/${ids[0]}`).expect(204);

      const active = await http().get('/agents').expect(200);
      expect(active.body).toMatchObject({ total: 2, limit: 20, offset: 0 });
      expect(active.body.items.map((a: { name: string }) => a.name)).toEqual([
        'C',
        'B',
      ]);

      const archived = await http().get('/agents?status=archived').expect(200);
      expect(archived.body.total).toBe(1);
      expect(archived.body.items[0].id).toBe(ids[0]);

      const page = await http()
        .get('/agents?status=all&limit=2&offset=1')
        .expect(200);
      expect(page.body).toMatchObject({ total: 3, limit: 2, offset: 1 });
      expect(page.body.items.map((a: { name: string }) => a.name)).toEqual([
        'B',
        'A',
      ]);

      const { body } = await http().get('/agents?limit=101').expect(400);
      expect(body.issues[0].path).toBe('limit');
      await http().get('/agents?status=deleted').expect(400);
    });
  });

  describe('GET /agents/:id', () => {
    it('CA8: 404 para UUID inexistente e 400 para id inválido', async () => {
      await http().get(`/agents/${MISSING_ID}`).expect(404);
      const { body } = await http().get('/agents/abc').expect(400);
      expect(body.issues[0].path).toBe('id');
    });
  });

  describe('PATCH /agents/:id', () => {
    it('CA3: muda só o endpoint e preserva o cron', async () => {
      const created = await create(validPayload);
      const { body } = await http()
        .patch(`/agents/${created.body.id}`)
        .send({ triggers: { endpoint: { enabled: false } } })
        .expect(200);
      expect(body.triggers).toEqual({
        endpoint: { enabled: false },
        cron: validPayload.triggers.cron,
        agent: noAgentTrigger,
      });
    });

    it('CA4: rejeita expressão inválida e não grava', async () => {
      const created = await create(validPayload);
      await http()
        .patch(`/agents/${created.body.id}`)
        .send({ triggers: { cron: { expression: '61 * * * *' } } })
        .expect(400);
      const { body } = await http().get(`/agents/${created.body.id}`);
      expect(body.triggers.cron.expression).toBe('0 9 * * 1-5');
    });

    it('CA9: só instructions e updatedAt mudam', async () => {
      const created = await create(validPayload);
      await new Promise((resolve) => setTimeout(resolve, 10));

      const { body } = await http()
        .patch(`/agents/${created.body.id}`)
        .send({ instructions: 'Novas instruções' })
        .expect(200);

      // Mudar as instruções também cria a v2 (spec 002, RF2).
      const { instructions, updatedAt, currentVersion, ...rest } = body;
      const {
        instructions: _oldInstructions,
        updatedAt: oldUpdatedAt,
        currentVersion: _oldVersion,
        ...oldRest
      } = created.body;
      expect(instructions).toBe('Novas instruções');
      expect(currentVersion).toBe(2);
      expect(rest).toEqual(oldRest);
      expect(new Date(updatedAt).getTime()).toBeGreaterThan(
        new Date(oldUpdatedAt).getTime(),
      );
    });

    it('CA14: habilitar cron sem expressão salva e body vazio dão 400', async () => {
      const created = await create(minimalPayload);
      await http()
        .patch(`/agents/${created.body.id}`)
        .send({ triggers: { cron: { enabled: true } } })
        .expect(400);

      const { body } = await http()
        .patch(`/agents/${created.body.id}`)
        .send({})
        .expect(400);
      expect(body.issues).toEqual([{ path: '', message: expect.any(String) }]);
    });

    it('responde 404 para agente inexistente', async () => {
      await http()
        .patch(`/agents/${MISSING_ID}`)
        .send({ name: 'x' })
        .expect(404);
    });

    it('responde 409 ao renomear para nome de outro agente ativo', async () => {
      await create({ ...minimalPayload, name: 'Primeiro' });
      const second = await create({ ...minimalPayload, name: 'Segundo' });
      await http()
        .patch(`/agents/${second.body.id}`)
        .send({ name: 'PRIMEIRO' })
        .expect(409);
    });
  });

  describe('DELETE /agents/:id', () => {
    it('CA10: arquiva, é idempotente, bloqueia edição e mantém leitura', async () => {
      const created = await create(validPayload);
      const id = created.body.id;

      await http().delete(`/agents/${id}`).expect(204);
      await http().delete(`/agents/${id}`).expect(204);
      await http().patch(`/agents/${id}`).send({ name: 'Novo' }).expect(409);

      const { body } = await http().get(`/agents/${id}`).expect(200);
      expect(body.status).toBe('archived');
      expect(body.archivedAt).toEqual(expect.any(String));
    });

    it('CA17: arquivar não altera os triggers', async () => {
      const created = await create(validPayload);
      await http().delete(`/agents/${created.body.id}`).expect(204);
      const { body } = await http().get(`/agents/${created.body.id}`);
      expect(body.triggers).toEqual(created.body.triggers);
    });

    it('responde 404 para agente inexistente', async () => {
      await http().delete(`/agents/${MISSING_ID}`).expect(404);
    });
  });

  it('CA12: falha em agent_configs desfaz a criação do agente', async () => {
    const repository = app.get(AgentsRepository);
    // Viola o CHECK de agent_configs (cron habilitado sem expressão) depois
    // que a linha de agents já foi inserida na transação.
    await expect(
      repository.create({
        name: 'Quebrado',
        description: '',
        instructions: 'x',
        model: 'openai/gpt-5.6-luna',
        tools: [],
        objective: '',
        temperature: null,
        executionMode: 'loop',
        knowledgeCollectionIds: [],
        requiresApproval: false,
        memory: { enabled: true },
        triggers: {
          endpoint: { enabled: true },
          cron: { enabled: true, expression: null, timezone: 'UTC' },
          agent: { enabled: false, targetAgentId: null },
        },
      }),
    ).rejects.toThrow();
    expect(await countRows('agents')).toBe(0);
  });

  it('CA13: só as cinco rotas de /agents existem; não há webhook', async () => {
    await http().get('/').expect(404);
    await http().post('/webhooks/agents/token').expect(404);
    await http().put(`/agents/${MISSING_ID}`).send({}).expect(404);
  });

  describe('registro na Mastra', () => {
    it('registra a versão atual, mantém versões lado a lado e remove ao arquivar', async () => {
      const service = app.get(AgentsService);
      const mastra = app.get(Mastra);
      const { body } = await create(minimalPayload).expect(201);
      const id = body.id as string;

      const first = await service.runtimeAgent(id);
      expect(mastra.getAgentById(first.id)).toBe(first);
      expect(await first.getInstructions()).toBe('Resuma.');
      expect(await service.runtimeAgent(id)).toBe(first);

      await http()
        .patch(`/agents/${id}`)
        .send({
          instructions: 'Resuma em tópicos.',
          model: 'openai/gpt-5.6-luna',
        })
        .expect(200);
      const edited = await service.runtimeAgent(id);
      expect(edited.id).not.toBe(first.id);
      expect(mastra.getAgentById(first.id)).toBe(first);
      expect(await edited.getInstructions()).toBe('Resuma em tópicos.');
      const model = await edited.getModel();
      expect(`${model.provider}/${model.modelId}`).toBe('openai/gpt-5.6-luna');

      await http().delete(`/agents/${id}`).expect(204);
      expect(Object.keys(mastra.listAgents())).not.toContain(first.id);
      expect(Object.keys(mastra.listAgents())).not.toContain(edited.id);
      await expect(service.runtimeAgent(id)).rejects.toThrow();
    });
  });
});
