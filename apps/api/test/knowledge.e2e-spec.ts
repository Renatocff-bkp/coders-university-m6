// E2E da base de conhecimento (spec 005). Postgres real; o índice vetorial é
// o `InMemoryVectorStore` e os embeddings vêm do `HashingEmbedder` (nenhum
// provedor externo nem o Pinecone são chamados). O runner falso roda o
// AgentLoop de verdade com a tool `knowledge_search` do catálogo.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { AppModule } from '../src/app.module.js';
import { IndexReconciler } from '../src/modules/knowledge/index.reconciler.js';
import { IngestionExecutor } from '../src/modules/knowledge/ingestion.executor.js';
import { IngestionSweeper } from '../src/modules/knowledge/ingestion.sweeper.js';
import {
  KNOWLEDGE_CONFIG,
  loadKnowledgeConfig,
} from '../src/modules/knowledge/knowledge.config.js';
import { RunExecutor } from '../src/modules/runs/run.executor.js';
import { RUNS_CONFIG } from '../src/modules/runs/runs.config.js';
import { AgentLoop, type Decision } from '../src/shared/agent-loop/index.js';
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
import { HashingEmbedder } from './fakes/hashing-embedder.js';
import { restoreProviderKeys, useProviderKeys } from './provider-keys.js';

const fixtures = join(import.meta.dirname, 'fixtures', 'knowledge');
const fixture = (name: string) => readFileSync(join(fixtures, name));
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

/** Limites pequenos para testar 413/400 sem arquivos enormes. */
const knowledgeConfig = {
  ...loadKnowledgeConfig({ NODE_ENV: 'test' }),
  chunkSize: 200,
  chunkOverlap: 40,
  maxFileBytes: 200_000,
  maxFiles: 6,
  maxTextChars: 5_000,
};

const goal = { status: 'in_progress' as const, progress: 'buscando' };
const search = (query: string): Decision => ({
  kind: 'use_tool',
  thought: 'consultar a base',
  tool: 'knowledge_search',
  input: { query },
  goal,
});
const done: Decision = {
  kind: 'final_answer',
  thought: 'pronto',
  answer: 'feito',
  goal: { status: 'achieved', progress: 'ok' },
};

describe('Base de conhecimento (e2e)', () => {
  let app: INestApplication<App>;
  let db: Database;
  let ingestion: IngestionExecutor;
  let runs: RunExecutor;
  const embedder = new HashingEmbedder();
  const store = new InMemoryVectorStore();
  let script: Decision[] = [];
  let requests: AgentRunRequest[] = [];

  const runner = {
    run: async (req: AgentRunRequest): Promise<AgentRunResult> => {
      requests.push(req);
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
          {
            knowledge: req.knowledge,
          },
        ),
        signal: req.signal,
      });
      return toRunResult(result);
    },
  };

  const http = () => request(app.getHttpServer());
  const createCollection = async (name = 'RH') =>
    (
      await http()
        .post('/knowledge/collections')
        .send({ name, description: 'Políticas internas' })
        .expect(201)
    ).body as { id: string; name: string };
  const paste = (collectionId: string, title: string, content: string) =>
    http()
      .post(`/knowledge/collections/${collectionId}/documents/text`)
      .send({ title, content });
  const upload = (collectionId: string, files: [string, Buffer][]) => {
    let req = http().post(
      `/knowledge/collections/${collectionId}/documents/files`,
    );
    for (const [name, buffer] of files) {
      req = req.attach('files', buffer, name);
    }
    return req;
  };
  const documents = async (collectionId: string) =>
    (
      await http()
        .get(`/knowledge/collections/${collectionId}/documents`)
        .expect(200)
    ).body as {
      items: {
        id: string;
        title: string;
        status: string;
        error: string | null;
        chunkCount: number | null;
      }[];
      total: number;
    };
  const searchApi = (collectionIds: string[], query: string) =>
    http().post('/knowledge/search').send({ query, collectionIds });
  const vectorCount = () =>
    [...store.namespaces.values()].reduce((sum, items) => sum + items.size, 0);

  beforeAll(async () => {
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
      .useValue(knowledgeConfig)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = app.get<Database>(DATABASE);
    ingestion = app.get(IngestionExecutor);
    runs = app.get(RunExecutor);
  });

  beforeEach(async () => {
    await db.execute(
      sql`TRUNCATE agents, knowledge_collections, cache_entries CASCADE`,
    );
    useProviderKeys();
    store.clear();
    store.available = true;
    embedder.keyConfigured = true;
    embedder.calls.length = 0;
    script = [];
    requests = [];
  });

  afterEach(async () => {
    await ingestion.idle();
    await runs.idle();
  });

  afterAll(async () => {
    restoreProviderKeys();
    await app.close();
  });

  describe('coleções (RF1–RF3)', () => {
    it('cria, lista, renomeia e recusa nome repetido', async () => {
      const created = await createCollection('Manuais');
      expect(created).toMatchObject({
        name: 'Manuais',
        documents: { total: 0 },
        chunkCount: 0,
      });
      expect(created).not.toHaveProperty('namespace');
      await http()
        .post('/knowledge/collections')
        .send({ name: '  manuais ' })
        .expect(409);
      await http()
        .patch(`/knowledge/collections/${created.id}`)
        .send({ name: 'Manuais internos' })
        .expect(200);
      const { body } = await http().get('/knowledge/collections').expect(200);
      expect(body.items.map((c: { name: string }) => c.name)).toEqual([
        'Manuais internos',
      ]);
      await http().get(`/knowledge/collections/${MISSING_ID}`).expect(404);
      await http()
        .post('/knowledge/collections')
        .send({ name: '' })
        .expect(400)
        .expect(({ body: error }) => expect(error.issues[0].path).toBe('name'));
    });

    it('excluir apaga documentos e o namespace; o detalhe mostra o uso por versões', async () => {
      const collection = await createCollection();
      await paste(
        collection.id,
        'Férias',
        'Pedido de férias com antecedência.',
      ).expect(202);
      await ingestion.idle();
      expect(vectorCount()).toBeGreaterThan(0);

      await http()
        .post('/agents')
        .send({
          name: 'Assistente RH',
          instructions: 'Responda com base nas políticas.',
          model: 'anthropic/claude-haiku-5-5',
          tools: ['knowledge_search'],
          knowledgeCollectionIds: [collection.id],
        })
        .expect(201);
      const { body: detail } = await http()
        .get(`/knowledge/collections/${collection.id}`)
        .expect(200);
      expect(detail.usage).toEqual({ versions: 1, agents: 1 });

      await http()
        .delete(`/knowledge/collections/${collection.id}`)
        .expect(204);
      expect(vectorCount()).toBe(0);
      const rows = await db.execute(
        sql`select count(*)::int as n from knowledge_documents`,
      );
      expect(rows.rows[0]).toEqual({ n: 0 });
    });
  });

  describe('ingestão de texto (RF4, RF7–RF9)', () => {
    it('CA3: pending → ready, com trechos e tokens; repetido → 409', async () => {
      const collection = await createCollection();
      const content = Array.from(
        { length: 12 },
        (_, i) =>
          `Regra ${i}: reembolso aprovado em até 30 dias com nota fiscal.`,
      ).join('\n\n');
      const { body: doc } = await paste(
        collection.id,
        'Política',
        content,
      ).expect(202);
      expect(doc).toMatchObject({ status: 'pending', sourceType: 'text' });

      await ingestion.idle();
      const { body: ready } = await http()
        .get(`/knowledge/documents/${doc.id}`)
        .expect(200);
      expect(ready.status).toBe('ready');
      expect(ready.chunkCount).toBeGreaterThan(1);
      expect(ready.embeddingTokens).toBeGreaterThan(0);
      expect(ready.preview.length).toBeGreaterThan(0);
      expect(ready.collectionName).toBe('RH');
      expect(vectorCount()).toBe(ready.chunkCount);

      const { body: dup } = await paste(
        collection.id,
        'Cópia',
        `  ${content}  `,
      ).expect(409);
      expect(dup).toMatchObject({ code: 'duplicate', documentId: doc.id });
    });

    it('valida título e o limite de caracteres', async () => {
      const collection = await createCollection();
      await paste(collection.id, '', 'x').expect(400);
      const { body } = await paste(
        collection.id,
        'Grande',
        'x'.repeat(5_001),
      ).expect(400);
      expect(body.issues).toEqual([
        { path: 'content', message: expect.stringContaining('5000') },
      ]);
      await paste(MISSING_ID, 'x', 'y').expect(404);
    });
  });

  describe('ingestão de arquivos (RF5, RF6, RF9)', () => {
    it('CA4: aceita .md, .txt, .pdf, .docx e .doc e todos chegam a ready', async () => {
      const collection = await createCollection();
      const { body } = await upload(collection.id, [
        ['ferias.md', fixture('ferias.md')],
        ['atendimento.txt', fixture('atendimento.txt')],
        ['politica.pdf', fixture('politica.pdf')],
        ['Política (Word).docx', fixture('politica.docx')],
        ['antigo.doc', fixture('politica.doc')],
      ]).expect(202);
      expect(body.rejected).toEqual([]);
      expect(body.documents.map((d: { title: string }) => d.title)).toEqual([
        'ferias',
        'atendimento',
        'politica',
        'Política (Word)',
        'antigo',
      ]);

      await ingestion.idle();
      const list = await documents(collection.id);
      const byTitle = Object.fromEntries(list.items.map((d) => [d.title, d]));
      expect(byTitle.ferias.status).toBe('ready');
      expect(byTitle.atendimento.status).toBe('ready');
      // .pdf, .docx e .doc têm o mesmo texto: os que extraem exatamente o
      // mesmo conteúdo viram duplicata; os demais ficam prontos.
      const sameText = [
        byTitle.politica,
        byTitle['Política (Word)'],
        byTitle.antigo,
      ];
      expect(sameText.some((d) => d.status === 'ready')).toBe(true);
      for (const doc of sameText.filter((d) => d.status !== 'ready')) {
        expect(doc).toMatchObject({
          status: 'failed',
          error: expect.stringMatching(/já existe nesta coleção/),
        });
      }
    });

    it('CA4: cada formato, sozinho, chega a ready', async () => {
      for (const [name, file] of [
        ['politica.pdf', 'politica.pdf'],
        ['politica.docx', 'politica.docx'],
        ['politica.doc', 'politica.doc'],
      ]) {
        const collection = await createCollection(name);
        await upload(collection.id, [[name, fixture(file)]]).expect(202);
        await ingestion.idle();
        const [doc] = (await documents(collection.id)).items;
        expect({ name, status: doc.status }).toEqual({ name, status: 'ready' });
      }
    });

    it('CA5: recusa tipo e conteúdo inválidos sem barrar os válidos', async () => {
      const collection = await createCollection();
      const { body } = await upload(collection.id, [
        ['virus.pdf', Buffer.from('MZ\x90\x00 executável')],
        ['planilha.xlsx', Buffer.from('PK\x03\x04')],
        ['vazio.txt', Buffer.alloc(0)],
        ['ok.txt', fixture('atendimento.txt')],
      ]).expect(202);
      expect(body.documents).toHaveLength(1);
      expect(body.rejected).toEqual([
        expect.objectContaining({
          fileName: 'virus.pdf',
          reason: 'invalid_content',
        }),
        expect.objectContaining({
          fileName: 'planilha.xlsx',
          reason: 'unsupported_type',
        }),
        expect.objectContaining({ fileName: 'vazio.txt', reason: 'empty' }),
      ]);
    });

    it('CA5: arquivo grande demais → 413; arquivos demais → 400; sem arquivo → 400', async () => {
      const collection = await createCollection();
      const { body: big } = await upload(collection.id, [
        ['grande.txt', Buffer.alloc(200_001, 'a')],
      ]).expect(413);
      expect(big.message).toMatch(/tamanho máximo/);
      const many = Array.from({ length: 7 }, (_, i) => [
        `a${i}.txt`,
        Buffer.from(`texto ${i}`),
      ]) as [string, Buffer][];
      const { body: tooMany } = await upload(collection.id, many).expect(400);
      expect(tooMany.message).toMatch(/Arquivos demais/);
      await http()
        .post(`/knowledge/collections/${collection.id}/documents/files`)
        .expect(400);
      expect((await documents(collection.id)).total).toBe(0);
    });

    it('CA7: PDF sem texto → failed com mensagem clara', async () => {
      const collection = await createCollection();
      await upload(collection.id, [
        ['escaneado.pdf', fixture('escaneado.pdf')],
      ]).expect(202);
      await ingestion.idle();
      const [doc] = (await documents(collection.id)).items;
      expect(doc).toMatchObject({
        status: 'failed',
        error: 'Nenhum texto encontrado no arquivo.',
      });
      expect(vectorCount()).toBe(0);
    });

    it('CA6: o mesmo arquivo em outra coleção é aceito', async () => {
      const a = await createCollection('A');
      const b = await createCollection('B');
      await upload(a.id, [['ferias.md', fixture('ferias.md')]]).expect(202);
      await upload(b.id, [['ferias.md', fixture('ferias.md')]]).expect(202);
      await ingestion.idle();
      expect((await documents(a.id)).items[0].status).toBe('ready');
      expect((await documents(b.id)).items[0].status).toBe('ready');
    });
  });

  describe('documentos, busca e índice', () => {
    it('CA8/CA9: busca acha o trecho relevante; excluir tira da busca', async () => {
      const collection = await createCollection();
      const { body: refund } = await paste(
        collection.id,
        'Reembolso',
        'Reembolso aprovado em até 30 dias mediante nota fiscal.',
      ).expect(202);
      await paste(
        collection.id,
        'Férias',
        'Férias pedidas com 30 dias de antecedência no portal.',
      ).expect(202);
      await ingestion.idle();

      const { body: found } = await searchApi(
        [collection.id],
        'como pedir reembolso',
      ).expect(200);
      expect(found.items[0]).toMatchObject({
        documentTitle: 'Reembolso',
        collectionName: 'RH',
      });
      expect(found.items[0].score).toBeGreaterThan(found.items[1]?.score ?? 0);

      await http().delete(`/knowledge/documents/${refund.id}`).expect(204);
      const { body: after } = await searchApi(
        [collection.id],
        'reembolso',
      ).expect(200);
      expect(
        after.items.map((i: { documentTitle: string }) => i.documentTitle),
      ).not.toContain('Reembolso');
      await http().delete(`/knowledge/documents/${refund.id}`).expect(404);
    });

    it('RF14: documento em processamento não pode ser excluído', async () => {
      const collection = await createCollection();
      const { body: doc } = await paste(
        collection.id,
        'X',
        'texto qualquer aqui',
      ).expect(202);
      await ingestion.idle();
      await db.execute(
        sql`update knowledge_documents set status = 'processing' where id = ${doc.id}`,
      );
      await http().delete(`/knowledge/documents/${doc.id}`).expect(409);
    });

    it('CA11/RF11: sem chave → 422; Pinecone fora → 503; status mostra os dois', async () => {
      const collection = await createCollection();
      embedder.keyConfigured = false;
      const { body: noKey } = await paste(collection.id, 'X', 'y').expect(422);
      expect(noKey.code).toBe('embedding_key_missing');
      embedder.keyConfigured = true;

      store.available = false;
      const { body: down } = await upload(collection.id, [
        ['a.txt', fixture('atendimento.txt')],
      ]).expect(503);
      expect(down.code).toBe('vector_store_unavailable');
      const { body: status } = await http()
        .get('/knowledge/status')
        .expect(200);
      expect(status.vectorStore.reachable).toBe(false);
      expect(status.embedding).toMatchObject({
        configured: true,
        dimensions: 1536,
      });
      expect(status.limits).toMatchObject({
        maxFiles: 6,
        maxFileBytes: 200_000,
      });
      expect((await documents(collection.id)).total).toBe(0);
    });

    it('CA10: índice perdido → status divergente → reindexa do Postgres sem gerar embeddings', async () => {
      const collection = await createCollection();
      await paste(
        collection.id,
        'Política',
        'Reembolso em até 30 dias com nota fiscal.',
      ).expect(202);
      await ingestion.idle();
      const expected = vectorCount();
      const embeddingCalls = embedder.calls.length;

      store.clear();
      const { body: before } = await http()
        .get('/knowledge/status')
        .expect(200);
      expect(before).toMatchObject({
        diverged: true,
        vectors: 0,
        chunks: expected,
      });

      await app.get(IndexReconciler).reconcile();
      expect(vectorCount()).toBe(expected);
      expect(embedder.calls.length).toBe(embeddingCalls);
      const { body: after } = await http().get('/knowledge/status').expect(200);
      expect(after).toMatchObject({ diverged: false, vectors: expected });

      await http().post('/knowledge/reindex').expect(202);
      store.available = false;
      await http().post('/knowledge/reindex').expect(503);
    });

    it('CA15: documento sem pulso vira failed (varredura)', async () => {
      const collection = await createCollection();
      const { body: doc } = await paste(
        collection.id,
        'X',
        'texto aqui',
      ).expect(202);
      await ingestion.idle();
      await db.execute(
        sql`update knowledge_documents set status = 'pending', updated_at = now() - interval '1 hour' where id = ${doc.id}`,
      );
      const swept = await app.get(IngestionSweeper).sweep();
      expect(swept).toEqual([doc.id]);
      const { body } = await http()
        .get(`/knowledge/documents/${doc.id}`)
        .expect(200);
      expect(body).toMatchObject({
        status: 'failed',
        error: 'Processamento interrompido; envie o arquivo de novo.',
      });
    });
  });

  describe('agentes e a tool knowledge_search (RF19–RF21)', () => {
    it('CA12: exige coleção com a tool, recusa inexistente e versiona ao mudar', async () => {
      const collection = await createCollection();
      const base = {
        name: 'Assistente',
        instructions: 'Use a base.',
        model: 'anthropic/claude-haiku-5-5',
      };
      const { body: missing } = await http()
        .post('/agents')
        .send({ ...base, tools: ['knowledge_search'] })
        .expect(400);
      expect(missing.issues[0].path).toBe('knowledgeCollectionIds');
      await http()
        .post('/agents')
        .send({
          ...base,
          tools: ['knowledge_search'],
          knowledgeCollectionIds: [MISSING_ID],
        })
        .expect(400);

      const { body: agent } = await http()
        .post('/agents')
        .send({
          ...base,
          tools: ['knowledge_search'],
          knowledgeCollectionIds: [collection.id],
        })
        .expect(201);
      expect(agent).toMatchObject({
        currentVersion: 1,
        knowledgeCollectionIds: [collection.id],
      });

      const other = await createCollection('Outra');
      const { body: edited } = await http()
        .patch(`/agents/${agent.id}`)
        .send({ knowledgeCollectionIds: [collection.id, other.id] })
        .expect(200);
      expect(edited.currentVersion).toBe(2);
      const { body: v1 } = await http()
        .get(`/agents/${agent.id}/versions/1`)
        .expect(200);
      expect(v1.knowledgeCollectionIds).toEqual([collection.id]);

      const { body: off } = await http()
        .patch(`/agents/${agent.id}`)
        .send({ tools: [] })
        .expect(200);
      expect(off).toMatchObject({
        currentVersion: 3,
        knowledgeCollectionIds: [],
      });
    });

    it('CA13: a Run chama a tool e recebe os trechos só das coleções da versão', async () => {
      const mine = await createCollection('Minha');
      const secret = await createCollection('Segredo');
      await paste(
        mine.id,
        'Reembolso',
        'Política de reembolso: até 30 dias com nota fiscal.',
      ).expect(202);
      await paste(
        secret.id,
        'Salários',
        'Tabela de reembolso salarial confidencial.',
      ).expect(202);
      await ingestion.idle();

      const { body: agent } = await http()
        .post('/agents')
        .send({
          name: 'Atendente',
          instructions: 'Responda pela base.',
          model: 'anthropic/claude-haiku-5-5',
          tools: ['knowledge_search'],
          knowledgeCollectionIds: [mine.id],
        })
        .expect(201);
      script = [
        {
          kind: 'use_tool',
          thought: 'tentar outra coleção',
          tool: 'knowledge_search',
          // O modelo tenta escolher coleções: o schema não aceita o campo.
          input: { query: 'reembolso', collectionIds: [secret.id] },
          goal,
        },
        search('reembolso'),
        done,
      ];
      const { body: queued } = await http()
        .post(`/agents/${agent.id}/runs`)
        .send({ input: 'Qual o prazo de reembolso?' })
        .expect(202);
      await runs.idle();
      const { body: run } = await http().get(`/runs/${queued.id}`).expect(200);
      expect(run.status).toBe('succeeded');
      const observations = run.steps
        .filter((step: { phase: string }) => step.phase === 'observe')
        .map((step: { text: string }) => step.text)
        .join('\n');
      expect(observations).toContain('<base_de_conhecimento>');
      expect(observations).toContain('Política de reembolso');
      expect(observations).not.toContain('confidencial');
      expect(requests[0].knowledge).toBeDefined();
    });

    it('CA14: coleção excluída → a tool responde erro claro e a Run termina', async () => {
      const collection = await createCollection();
      const { body: agent } = await http()
        .post('/agents')
        .send({
          name: 'Órfão',
          instructions: 'x',
          model: 'anthropic/claude-haiku-5-5',
          tools: ['knowledge_search'],
          knowledgeCollectionIds: [collection.id],
        })
        .expect(201);
      await http()
        .delete(`/knowledge/collections/${collection.id}`)
        .expect(204);

      script = [search('qualquer coisa'), done];
      const { body: queued } = await http()
        .post(`/agents/${agent.id}/runs`)
        .send({ input: 'pergunta' })
        .expect(202);
      await runs.idle();
      const { body: run } = await http().get(`/runs/${queued.id}`).expect(200);
      expect(run.status).toBe('succeeded');
      expect(JSON.stringify(run.steps)).toContain(
        'Nenhuma coleção de conhecimento disponível para este agente.',
      );
    });
  });
});
