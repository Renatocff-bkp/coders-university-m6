// E2E do cache em duas camadas (spec 006). L2 real no Postgres de teste; a L1
// é o `FakeRedis` (mesma interface do cliente real) no lugar da conexão. Os
// embeddings vêm do `HashingEmbedder`, que conta as chamadas: é assim que se
// prova hit e miss. Nenhum provedor externo, Pinecone ou Redis real é chamado.
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { AppModule } from '../src/app.module.js';
import { IngestionExecutor } from '../src/modules/knowledge/ingestion.executor.js';
import {
  KNOWLEDGE_CONFIG,
  loadKnowledgeConfig,
} from '../src/modules/knowledge/knowledge.config.js';
import { RunExecutor } from '../src/modules/runs/run.executor.js';
import { RUNS_CONFIG } from '../src/modules/runs/runs.config.js';
import { AgentLoop, type Decision } from '../src/shared/agent-loop/index.js';
import { CACHE, type Cache } from '../src/shared/cache/cache-port.js';
import {
  CACHE_CONFIG,
  loadCacheConfig,
} from '../src/shared/cache/cache.config.js';
import { REDIS_CONNECTION } from '../src/shared/cache/cache.module.js';
import {
  DATABASE,
  type Database,
} from '../src/shared/database/database.module.js';
import {
  EMBEDDER,
  VECTOR_STORE,
} from '../src/shared/knowledge/knowledge-ports.js';
import {
  AGENT_RUNNER,
  type AgentRunRequest,
  type AgentRunResult,
} from '../src/shared/mastra/agent-runner.js';
import { toRunResult } from '../src/shared/mastra/loop-agent-runner.js';
import { AgentToolBox } from '../src/shared/mastra/tools/agent-toolbox.js';
import { InMemoryVectorStore } from '../src/shared/vector-store/in-memory-vector-store.js';
import { FakeRedis } from './fakes/fake-redis.js';
import { HashingEmbedder } from './fakes/hashing-embedder.js';
import { restoreProviderKeys, useProviderKeys } from './provider-keys.js';

const QUERY = 'Qual o prazo de reembolso de despesas?';
const goal = { status: 'in_progress' as const, progress: 'buscando' };
const done: Decision = {
  kind: 'final_answer',
  thought: 'pronto',
  answer: 'feito',
  goal: { status: 'achieved', progress: 'ok' },
};
const search = (query: string): Decision => ({
  kind: 'use_tool',
  thought: 'consultar a base',
  tool: 'knowledge_search',
  input: { query },
  goal,
});

interface Harness {
  app: INestApplication<App>;
  db: Database;
  cache: Cache;
  ingestion: IngestionExecutor;
  runs: RunExecutor;
  embedder: HashingEmbedder;
  store: InMemoryVectorStore;
  redis: FakeRedis;
  setScript(decisions: Decision[]): void;
}

async function createHarness(
  cacheEnv: Record<string, string> = {},
): Promise<Harness> {
  const embedder = new HashingEmbedder();
  const store = new InMemoryVectorStore();
  const redis = new FakeRedis();
  let script: Decision[] = [];

  const runner = {
    run: async (req: AgentRunRequest): Promise<AgentRunResult> => {
      const decisions = script;
      script = [];
      const loop = new AgentLoop({
        maxIterations: 6,
        maxRepeatedActions: 3,
        maxQuestionRounds: 1,
      });
      const result = await loop.run({
        task: req.input,
        reasoner: {
          reason: () => {
            const decision = decisions.shift();
            if (!decision) throw new Error('sem decisão roteirizada');
            return Promise.resolve({
              decision,
              usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
              finishReason: 'stop',
            });
          },
        },
        tools: AgentToolBox.fromIds(
          req.version.tools ?? [],
          {},
          { knowledge: req.knowledge },
        ),
        signal: req.signal,
      });
      return toRunResult(result);
    },
  };

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AGENT_RUNNER)
    .useValue(runner)
    .overrideProvider(RUNS_CONFIG)
    .useValue({
      timeoutMs: 300_000,
      maxConcurrency: 2,
      maxChainDepth: 1,
      maxPlanRounds: 2,
      timersEnabled: false,
    })
    .overrideProvider(EMBEDDER)
    .useValue(embedder)
    .overrideProvider(VECTOR_STORE)
    .useValue(store)
    .overrideProvider(KNOWLEDGE_CONFIG)
    .useValue({ ...loadKnowledgeConfig({ NODE_ENV: 'test' }), chunkSize: 200 })
    .overrideProvider(CACHE_CONFIG)
    .useValue(loadCacheConfig(cacheEnv))
    .overrideProvider(REDIS_CONNECTION)
    .useValue({ client: redis, close: () => Promise.resolve() })
    .compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  await app.init();
  return {
    app,
    db: app.get<Database>(DATABASE),
    cache: app.get<Cache>(CACHE),
    ingestion: app.get(IngestionExecutor),
    runs: app.get(RunExecutor),
    embedder,
    store,
    redis,
    setScript: (decisions) => {
      script = decisions;
    },
  };
}

describe('Cache em duas camadas (e2e)', () => {
  let h: Harness;
  let collectionId: string;

  const http = () => request(h.app.getHttpServer());
  const searchApi = (query: string) =>
    http()
      .post('/knowledge/search')
      .send({ query, collectionIds: [collectionId] });
  const status = async () =>
    (await http().get('/cache/status').expect(200)).body as {
      enabled: boolean;
      l1: { configured: boolean; reachable: boolean };
      l2: { reachable: boolean };
      namespaces: {
        namespace: string;
        l2Entries: number | null;
        hits: { l1: number; l2: number };
        misses: number;
      }[];
      since: string;
    };
  const cacheRows = () =>
    h.db.execute<{ key_hash: string; value: unknown; ttl: number }>(
      sql`SELECT key_hash, value, extract(epoch FROM expires_at - now())::int AS ttl FROM cache_entries`,
    );

  beforeAll(async () => {
    h = await createHarness();
  });

  beforeEach(async () => {
    await h.db.execute(sql`TRUNCATE agents, knowledge_collections CASCADE`);
    await h.cache.clear();
    useProviderKeys();
    h.store.clear();
    h.redis.data.clear();
    h.redis.down = false;
    h.embedder.keyConfigured = true;
    h.embedder.model = 'openai/text-embedding-3-small';

    const { body } = await http()
      .post('/knowledge/collections')
      .send({ name: 'Financeiro', description: 'Políticas' })
      .expect(201);
    collectionId = (body as { id: string }).id;
    await http()
      .post(`/knowledge/collections/${collectionId}/documents/text`)
      .send({
        title: 'Reembolso',
        content:
          'Política de reembolso de despesas: o prazo é de até 30 dias com nota fiscal.',
      })
      .expect(202);
    await h.ingestion.idle();
    h.embedder.calls.length = 0;
  });

  afterEach(async () => {
    await h.ingestion.idle();
    await h.runs.idle();
  });

  afterAll(async () => {
    restoreProviderKeys();
    await h.app.close();
  });

  it('CA1: a mesma consulta chama o embedder uma vez e devolve os mesmos trechos', async () => {
    const { body: first } = await searchApi(QUERY).expect(200);
    const { body: second } = await searchApi(QUERY).expect(200);

    expect(h.embedder.calls).toEqual([[QUERY]]);
    expect(second).toEqual(first);
    expect((first as { items: unknown[] }).items.length).toBeGreaterThan(0);
  });

  it('CA2: espaços são normalizados; maiúsculas contam', async () => {
    await searchApi('  política de férias ').expect(200);
    await searchApi('política   de férias').expect(200);
    expect(h.embedder.calls).toHaveLength(1);

    await searchApi('Política de férias').expect(200);
    expect(h.embedder.calls).toHaveLength(2);
  });

  it('CA3: duas Runs com a mesma consulta pela tool geram um embedding só', async () => {
    const { body: agent } = await http()
      .post('/agents')
      .send({
        name: 'Atendente',
        instructions: 'Responda pela base.',
        model: 'anthropic/claude-haiku-5-5',
        tools: ['knowledge_search'],
        knowledgeCollectionIds: [collectionId],
      })
      .expect(201);
    const observations: string[] = [];
    for (let i = 0; i < 2; i++) {
      h.setScript([search('prazo de reembolso'), done]);
      const { body: queued } = await http()
        .post(`/agents/${(agent as { id: string }).id}/runs`)
        .send({ input: 'Qual o prazo?' })
        .expect(202);
      await h.runs.idle();
      const { body: run } = await http()
        .get(`/runs/${(queued as { id: string }).id}`)
        .expect(200);
      expect((run as { status: string }).status).toBe('succeeded');
      observations.push(
        (run as { steps: { phase: string; text: string }[] }).steps
          .filter((step) => step.phase === 'observe')
          .map((step) => step.text)
          .join('\n'),
      );
    }
    expect(h.embedder.calls).toEqual([['prazo de reembolso']]);
    expect(observations[0]).toContain('Política de reembolso');
    const withoutTiming = (text: string) => text.replace(/\(\d+ ms\)/g, '');
    expect(withoutTiming(observations[1])).toBe(withoutTiming(observations[0]));
  });

  it('CA4: hit só na L2 repopula a L1 sem passar do tempo restante', async () => {
    await searchApi(QUERY).expect(200);
    await h.db.execute(
      sql`UPDATE cache_entries SET expires_at = now() + interval '100 seconds'`,
    );
    h.redis.data.clear();

    await searchApi(QUERY).expect(200);
    const [entry] = [...h.redis.data.values()];
    expect(entry.ex).toBeGreaterThan(0);
    expect(entry.ex).toBeLessThanOrEqual(100);

    await searchApi(QUERY).expect(200);
    expect(h.embedder.calls).toHaveLength(1);
    const { namespaces } = await status();
    expect(namespaces[0].hits).toEqual({ l1: 1, l2: 1 });
    expect(namespaces[0].misses).toBe(1);
  });

  it('CA5: com o Redis fora do ar a busca segue pela L2', async () => {
    h.redis.down = true;
    await searchApi(QUERY).expect(200);
    await searchApi(QUERY).expect(200);

    expect(h.embedder.calls).toHaveLength(1);
    const body = await status();
    expect(body.l1).toEqual({ configured: true, reachable: false });
    expect(body.l2).toEqual({ reachable: true });
    expect(body.namespaces[0].hits.l2).toBe(1);
  });

  it('CA8: linha vencida é miss e é substituída com nova validade', async () => {
    await searchApi(QUERY).expect(200);
    await h.db.execute(
      sql`UPDATE cache_entries SET expires_at = now() - interval '1 second'`,
    );
    h.redis.data.clear();

    await searchApi(QUERY).expect(200);
    expect(h.embedder.calls).toHaveLength(2);
    const { rows } = await cacheRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].ttl).toBeGreaterThan(2_500_000);
  });

  it('CA9: trocar o modelo de embeddings invalida as entradas', async () => {
    await searchApi(QUERY).expect(200);
    h.embedder.model = 'openai/text-embedding-3-large';
    await searchApi(QUERY).expect(200);
    expect(h.embedder.calls).toHaveLength(2);
  });

  it('CA10: valor corrompido é miss, sai das camadas e é regenerado', async () => {
    await searchApi(QUERY).expect(200);
    await h.db.execute(sql`UPDATE cache_entries SET value = '[1, 2]'::jsonb`);
    for (const [key, entry] of h.redis.data) {
      h.redis.data.set(key, { ...entry, value: '[1,2]' });
    }

    const { body } = await searchApi(QUERY).expect(200);
    expect(h.embedder.calls).toHaveLength(2);
    expect((body as { items: unknown[] }).items.length).toBeGreaterThan(0);
    const { rows } = await cacheRows();
    expect((rows[0].value as number[]).length).toBe(1536);
  });

  it('CA11/CA13: status sem segredos; nenhuma camada guarda o texto da consulta', async () => {
    await searchApi(QUERY).expect(200);
    await searchApi(QUERY).expect(200);

    const body = await status();
    expect(body).toMatchObject({
      enabled: true,
      l1: { configured: true, reachable: true },
      l2: { reachable: true },
      namespaces: [
        {
          namespace: 'embedding.query',
          l2Entries: 1,
          hits: { l1: 1, l2: 0 },
          misses: 1,
        },
      ],
    });
    expect(new Date(body.since).toISOString()).toBe(body.since);
    expect(JSON.stringify(body)).not.toContain('reembolso');

    const { rows } = await cacheRows();
    expect(rows[0].key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain('reembolso');
    expect([...h.redis.data.keys()]).toEqual([
      `cu6:embedding.query:${rows[0].key_hash}`,
    ]);
  });

  it('CA12: DELETE limpa o namespace ou tudo, só no prefixo, e valida o namespace', async () => {
    await searchApi(QUERY).expect(200);
    h.redis.data.set('outro-app:chave', { value: '1', ex: 10 });

    await http()
      .delete('/cache')
      .query({ namespace: 'embedding.query' })
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual({ l1Deleted: 1, l2Deleted: 1 }),
      );
    await searchApi(QUERY).expect(200);
    expect(h.embedder.calls).toHaveLength(2);

    const { body: invalid } = await http()
      .delete('/cache')
      .query({ namespace: 'foo' })
      .expect(400);
    expect((invalid as { issues: { path: string }[] }).issues[0].path).toBe(
      'namespace',
    );

    await http()
      .delete('/cache')
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual({ l1Deleted: 1, l2Deleted: 1 }),
      );
    expect([...h.redis.data.keys()]).toEqual(['outro-app:chave']);
  });

  it('CA14: sem a chave da OpenAI o erro da spec 005 continua, mesmo com cache', async () => {
    await searchApi(QUERY).expect(200);
    h.embedder.keyConfigured = false;
    const { body } = await searchApi(QUERY).expect(422);
    expect((body as { code: string }).code).toBe('embedding_key_missing');
  });
});

describe('Cache desligado (e2e, CA7)', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await createHarness({ CACHE_ENABLED: 'false' });
  });

  afterAll(async () => {
    restoreProviderKeys();
    await h.app.close();
  });

  it('a mesma consulta chama o embedder duas vezes e nada é gravado', async () => {
    await h.db.execute(sql`TRUNCATE agents, knowledge_collections CASCADE`);
    await h.db.execute(sql`TRUNCATE cache_entries`);
    useProviderKeys();
    const http = () => request(h.app.getHttpServer());
    const { body } = await http()
      .post('/knowledge/collections')
      .send({ name: 'Desligado' })
      .expect(201);
    const collectionId = (body as { id: string }).id;
    await http()
      .post(`/knowledge/collections/${collectionId}/documents/text`)
      .send({ title: 'Doc', content: 'Política de reembolso de despesas.' })
      .expect(202);
    await h.ingestion.idle();
    h.embedder.calls.length = 0;

    for (let i = 0; i < 2; i++) {
      await http()
        .post('/knowledge/search')
        .send({ query: QUERY, collectionIds: [collectionId] })
        .expect(200);
    }
    expect(h.embedder.calls).toHaveLength(2);
    const { rows } = await h.db.execute(
      sql`SELECT count(*)::int AS total FROM cache_entries`,
    );
    expect(rows[0]).toEqual({ total: 0 });
    expect(h.redis.data.size).toBe(0);
    const { body: statusBody } = await http().get('/cache/status').expect(200);
    expect((statusBody as { enabled: boolean }).enabled).toBe(false);
  });
});
