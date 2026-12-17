// E2E da memória dos agentes (spec 004, CA1–CA16). O AgentRunner é falso, mas
// roda o AgentLoop de verdade com um Reasoner roteirizado: as tools de memória
// e de notas passam pelo MemoryService e pelo Postgres reais. Nenhum provedor
// de LLM é chamado. Precisam do Postgres no ar (`bun run infra:up`).
import { Logger, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { AppModule } from '../src/app.module.js';
import {
  AgentLoop,
  type Decision,
  type LoopCheckpoint,
  type Perception,
  type ToolBox,
} from '../src/shared/agent-loop/index.js';
import {
  MEMORY_CONFIG,
  loadMemoryConfig,
} from '../src/modules/memory/memory.config.js';
import { RunExecutor } from '../src/modules/runs/run.executor.js';
import { RUNS_CONFIG } from '../src/modules/runs/runs.config.js';
import {
  DATABASE,
  type Database,
} from '../src/shared/database/database.module.js';
import {
  AGENT_RUNNER,
  type AgentRunRequest,
  type AgentRunResult,
} from '../src/shared/mastra/agent-runner.js';
import { toRunResult } from '../src/shared/mastra/loop-agent-runner.js';
import { restoreProviderKeys, useProviderKeys } from './provider-keys.js';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';
const payload = {
  name: 'Memorioso',
  instructions: 'Lembre-se do que importa.',
  model: 'anthropic/claude-haiku-5-5',
};

const goal = { status: 'in_progress' as const, progress: 'andando' };
const use = (tool: string, input: unknown): Decision => ({
  kind: 'use_tool',
  thought: `usar ${tool}`,
  tool,
  input,
  goal,
});
const done: Decision = {
  kind: 'final_answer',
  thought: 'pronto',
  answer: 'feito',
  goal: { status: 'achieved', progress: 'ok' },
};
const noTools: ToolBox = {
  specs: () => [],
  execute: () => Promise.resolve({ ok: false, error: 'sem tools' }),
};

describe('Memória dos agentes (e2e)', () => {
  let app: INestApplication<App>;
  let db: Database;
  let executor: RunExecutor;

  /** Percepções de cada execução do runner falso, na ordem. */
  let perceptions: Perception[] = [];
  /** Requisições recebidas pelo runner (para ver `memory` e `resume`). */
  let requests: AgentRunRequest[] = [];
  /** Decisões roteirizadas da próxima execução. */
  let script: Decision[] = [];

  const memoryConfig = loadMemoryConfig({});
  const runnerConfig = {
    timeoutMs: 300_000,
    maxConcurrency: 4,
    maxChainDepth: 2,
    maxPlanRounds: 2,
    timersEnabled: false,
  };
  const runner = {
    run: async (req: AgentRunRequest): Promise<AgentRunResult> => {
      requests.push(req);
      const decisions = script;
      script = [];
      const loop = new AgentLoop({
        maxIterations: 8,
        maxRepeatedActions: 3,
        maxQuestionRounds: 2,
      });
      const result = await loop.run({
        task: req.input,
        reasoner: {
          reason: (perception) => {
            perceptions.push(structuredClone(perception));
            const decision = decisions.shift();
            if (!decision) throw new Error('sem decisão roteirizada');
            return Promise.resolve({
              decision,
              usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
              finishReason: 'stop',
            });
          },
        },
        tools: noTools,
        signal: req.signal,
        memory: req.memory,
        onProgress: (progress) =>
          req.onProgress?.({
            notes: progress.notes,
            state: progress.state,
            iteration: progress.iteration,
            objective: progress.goal.objective,
            goalStatus: progress.goal.status,
            progress: progress.goal.progress,
          }),
        resume: req.resume
          ? {
              checkpoint: req.resume.checkpoint as LoopCheckpoint,
              answers: req.resume.answers,
            }
          : undefined,
      });
      return toRunResult(result);
    },
  };

  const http = () => request(app.getHttpServer());
  const createAgent = async (body: object = {}) =>
    (
      await http()
        .post('/agents')
        .send({ ...payload, ...body })
        .expect(201)
    ).body as { id: string; currentVersion: number };
  /** Roda o agente com o roteiro dado e devolve a Run já concluída. */
  const execute = async (
    agentId: string,
    decisions: Decision[],
    input = 'tarefa',
  ) => {
    script = decisions;
    const { body } = await http()
      .post(`/agents/${agentId}/runs`)
      .send({ input })
      .expect(202);
    await executor.idle();
    return (await http().get(`/runs/${body.id}`).expect(200)).body;
  };
  const memories = async (agentId: string) =>
    (await http().get(`/agents/${agentId}/memories`).expect(200)).body;
  const rows = async () =>
    (
      await db.execute<{ agent_id: string; content: string }>(
        sql`select agent_id, content from agent_memories order by created_at`,
      )
    ).rows;
  const lastObservation = (index = -1) =>
    perceptions.at(-1)?.history.at(index)?.observation;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AGENT_RUNNER)
      .useValue(runner)
      .overrideProvider(RUNS_CONFIG)
      .useValue(runnerConfig)
      .overrideProvider(MEMORY_CONFIG)
      .useValue(memoryConfig)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = app.get<Database>(DATABASE);
    executor = app.get(RunExecutor);
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE agents CASCADE`);
    useProviderKeys();
    perceptions = [];
    requests = [];
    script = [];
    Object.assign(memoryConfig, loadMemoryConfig({}));
  });

  afterEach(async () => {
    await executor.idle();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    restoreProviderKeys();
    await app.close();
  });

  describe('longo prazo', () => {
    it('CA1/CA2: grava com a origem e volta na Run seguinte, mesmo após nova versão', async () => {
      const agent = await createAgent();
      const run1 = await execute(agent.id, [
        use('memory_save', { content: 'Prefere respostas em tópicos' }),
        done,
      ]);
      expect(run1.status).toBe('succeeded');
      expect(run1.memoriesSaved).toEqual([
        { id: expect.any(String), content: 'Prefere respostas em tópicos' },
      ]);
      const stored = await db.execute<{
        source_run_id: string;
        number: number;
      }>(
        sql`select m.source_run_id, v.number from agent_memories m join agent_versions v on v.id = m.source_version_id`,
      );
      expect(stored.rows).toEqual([{ source_run_id: run1.id, number: 1 }]);

      await http()
        .patch(`/agents/${agent.id}`)
        .send({ instructions: 'Novas instruções' })
        .expect(200);
      perceptions = [];
      await execute(agent.id, [done]);
      expect(perceptions[0].memory?.items.map((i) => i.content)).toEqual([
        'Prefere respostas em tópicos',
      ]);
      const page = await memories(agent.id);
      expect(page.items[0]).toMatchObject({
        content: 'Prefere respostas em tópicos',
        sourceRun: { id: run1.id },
        sourceVersionNumber: 1,
      });
    });

    it('CA3/RNF1: um agente não lê, busca nem apaga memória de outro', async () => {
      const a = await createAgent({ name: 'A' });
      const b = await createAgent({ name: 'B' });
      await execute(b.id, [
        use('memory_save', { content: 'segredo do agente B sobre corrida' }),
        done,
      ]);
      const [{ id: bMemoryId }] = (await memories(b.id)).items;

      await execute(a.id, [
        use('memory_search', { query: 'corrida' }),
        use('memory_forget', { id: bMemoryId }),
        use('memory_forget', { id: bMemoryId.slice(0, 8) }),
        done,
      ]);
      const history = perceptions.at(-1)!.history;
      expect(history[0].observation?.content).toBe('{"results":[]}');
      expect(history[1].observation).toMatchObject({
        ok: false,
        content: 'Memória não encontrada.',
      });
      expect(history[2].observation?.ok).toBe(false);
      expect((await memories(b.id)).total).toBe(1);

      await http().delete(`/agents/${a.id}/memories/${bMemoryId}`).expect(404);
      expect((await memories(b.id)).total).toBe(1);
    });

    it('CA4: conteúdo repetido não duplica e avisa duplicate', async () => {
      const agent = await createAgent();
      await execute(agent.id, [
        use('memory_save', { content: 'Gosta de café' }),
        use('memory_save', { content: '  gosta DE café ' }),
        done,
      ]);
      expect(lastObservation()?.content).toContain('"duplicate":true');
      expect((await memories(agent.id)).total).toBe(1);
    });

    it('CA5: no limite, recusa nova e mantém a contagem', async () => {
      memoryConfig.maxItems = 2;
      const agent = await createAgent();
      await execute(agent.id, [
        use('memory_save', { content: 'um' }),
        use('memory_save', { content: 'dois' }),
        use('memory_save', { content: 'três' }),
        use('memory_save', { content: 'UM' }),
        done,
      ]);
      const history = perceptions.at(-1)!.history;
      expect(history[2].observation).toMatchObject({ ok: false });
      expect(history[2].observation?.content).toContain('memory_forget');
      // Repetir uma existente continua permitido no limite.
      expect(history[3].observation?.ok).toBe(true);
      expect((await memories(agent.id)).total).toBe(2);
    });

    it('CA6: injeta só as recentes, informa o total e a busca acha as omitidas', async () => {
      memoryConfig.recentLimit = 5;
      const agent = await createAgent();
      for (let i = 1; i <= 8; i++) {
        await db.execute(
          sql`insert into agent_memories (agent_id, content, created_at) values (${agent.id}, ${`fato numero ${i} sobre jardinagem${i === 1 ? ' especial' : ''}`}, now() + ${i} * interval '1 second')`,
        );
      }
      await execute(agent.id, [
        use('memory_search', { query: 'especial' }),
        done,
      ]);
      const memory = perceptions[0].memory!;
      expect(memory.items).toHaveLength(5);
      expect(memory.total).toBe(8);
      expect(memory.items[0].content).toContain('numero 8');
      expect(memory.items.some((i) => i.content.includes('especial'))).toBe(
        false,
      );
      expect(lastObservation()?.content).toContain('numero 1');
    });

    it('busca textual usa o stemming em português', async () => {
      const agent = await createAgent();
      await execute(agent.id, [
        use('memory_save', { content: 'O cliente gosta de corridas matinais' }),
        use('memory_search', { query: 'corrida' }),
        done,
      ]);
      expect(lastObservation()?.content).toContain('corridas matinais');
    });

    it('CA7/RNF2: mascara segredos e nenhum log traz o conteúdo', async () => {
      const logged: string[] = [];
      for (const level of ['log', 'warn', 'error'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation(
          (...args: unknown[]) => {
            logged.push(JSON.stringify(args));
          },
        );
      }
      const agent = await createAgent();
      await execute(agent.id, [
        use('memory_save', {
          content: 'token sk-abcdef123456 do ambiente zebra',
        }),
        done,
      ]);
      const [{ content }] = await rows();
      expect(content).toBe('token sk-*** do ambiente zebra');
      expect(logged.length).toBeGreaterThan(0);
      expect(logged.join('\n')).not.toContain('zebra');
      expect(logged.join('\n')).not.toContain('abcdef123456');
    });

    it('memory_forget apaga a memória do próprio agente (prefixo curto)', async () => {
      const agent = await createAgent();
      await execute(agent.id, [
        use('memory_save', { content: 'desatualizado' }),
        done,
      ]);
      const [{ id }] = (await memories(agent.id)).items;
      await execute(agent.id, [
        use('memory_forget', { id: id.slice(0, 8) }),
        done,
      ]);
      expect(lastObservation()?.ok).toBe(true);
      expect((await memories(agent.id)).total).toBe(0);
    });
  });

  describe('curto prazo', () => {
    it('CA8: as notas valem nas voltas seguintes e ficam gravadas na Run', async () => {
      const agent = await createAgent();
      const run = await execute(agent.id, [
        use('note_set', { key: 'cliente', value: 'ACME' }),
        done,
      ]);
      expect(perceptions[1].memory?.notes).toEqual({ cliente: 'ACME' });
      expect(run.notes).toEqual({ cliente: 'ACME' });
    });

    it('CA10: a Run seguinte começa sem notas', async () => {
      const agent = await createAgent();
      await execute(agent.id, [
        use('note_set', { key: 'a', value: '1' }),
        done,
      ]);
      perceptions = [];
      const second = await execute(agent.id, [done]);
      expect(perceptions[0].memory?.notes).toEqual({});
      expect(second.notes).toEqual({});
    });

    it('CA9: as notas sobrevivem à pausa para perguntas', async () => {
      const agent = await createAgent();
      const paused = await execute(agent.id, [
        use('note_set', { key: 'passo', value: 'um' }),
        {
          kind: 'ask_user',
          thought: 'falta',
          questions: [{ question: 'Qual?', options: ['A', 'B'] }],
          goal,
        },
      ]);
      expect(paused.status).toBe('waiting_input');
      expect(paused.notes).toEqual({ passo: 'um' });

      script = [done];
      perceptions = [];
      await http()
        .post(`/runs/${paused.id}/answers`)
        .send({ answers: ['A'] })
        .expect(202);
      await executor.idle();
      expect(requests.at(-1)?.resume).toBeDefined();
      expect(perceptions[0].memory?.notes).toEqual({ passo: 'um' });
      const finished = (await http().get(`/runs/${paused.id}`).expect(200))
        .body;
      expect(finished.status).toBe('succeeded');
      expect(finished.notes).toEqual({ passo: 'um' });
    });

    it('CA11: limites das notas devolvem erro e não alteram nada', async () => {
      const agent = await createAgent();
      const run = await execute(agent.id, [
        use('note_set', { key: 'a', value: 'x'.repeat(2001) }),
        use('note_set', { key: 'ok', value: 'valido' }),
        done,
      ]);
      expect(perceptions.at(-1)!.history[0].observation?.ok).toBe(false);
      expect(run.notes).toEqual({ ok: 'valido' });
    });
  });

  describe('configuração e API', () => {
    it('CA12: com a memória desligada não há tools, seções nem gravação', async () => {
      const agent = await createAgent();
      await execute(agent.id, [
        use('memory_save', { content: 'guardado antes' }),
        done,
      ]);
      await http()
        .patch(`/agents/${agent.id}`)
        .send({ memory: { enabled: false } })
        .expect(200);
      perceptions = [];
      const run = await execute(agent.id, [done]);
      expect(requests.at(-1)?.memory).toBeUndefined();
      expect(perceptions[0].memory).toBeNull();
      expect(run.notes).toEqual({});
      expect((await memories(agent.id)).total).toBe(1);
    });

    it('CA16: memory.enabled não cria versão e vem no agente', async () => {
      const agent = await createAgent();
      const { body } = await http()
        .patch(`/agents/${agent.id}`)
        .send({ memory: { enabled: false } })
        .expect(200);
      expect(body.memory).toEqual({ enabled: false });
      expect(body.currentVersion).toBe(agent.currentVersion);
      const created = await createAgent({
        name: 'Sem memória',
        memory: { enabled: false },
      });
      expect(
        (await http().get(`/agents/${created.id}`).expect(200)).body.memory,
      ).toEqual({ enabled: false });
    });

    it('CA13: agente arquivado lista e apaga memórias, mas não executa', async () => {
      const agent = await createAgent();
      await execute(agent.id, [use('memory_save', { content: 'fica' }), done]);
      const [{ id }] = (await memories(agent.id)).items;
      await http().delete(`/agents/${agent.id}`).expect(204);
      expect((await memories(agent.id)).total).toBe(1);
      await http()
        .post(`/agents/${agent.id}/runs`)
        .send({ input: 'x' })
        .expect(409);
      await http().delete(`/agents/${agent.id}/memories/${id}`).expect(204);
      expect((await memories(agent.id)).total).toBe(0);
    });

    it('GET/DELETE: pagina, valida ids e responde 404', async () => {
      const agent = await createAgent();
      await http().get(`/agents/${MISSING_ID}/memories`).expect(404);
      await http().get('/agents/nao-uuid/memories').expect(400);
      await http()
        .delete(`/agents/${agent.id}/memories/${MISSING_ID}`)
        .expect(404);
      await http().delete(`/agents/${agent.id}/memories/xx`).expect(400);
      for (let i = 1; i <= 3; i++) {
        await db.execute(
          sql`insert into agent_memories (agent_id, content, created_at) values (${agent.id}, ${`m${i}`}, now() + ${i} * interval '1 second')`,
        );
      }
      const page = (
        await http()
          .get(`/agents/${agent.id}/memories?limit=2&offset=1`)
          .expect(200)
      ).body;
      expect(page).toMatchObject({ total: 3, limit: 2, offset: 1 });
      expect(page.items.map((i: { content: string }) => i.content)).toEqual([
        'm2',
        'm1',
      ]);
    });

    it('apagar a Run de origem mantém a memória sem origem', async () => {
      const agent = await createAgent();
      await execute(agent.id, [use('memory_save', { content: 'ficou' }), done]);
      await db.execute(sql`delete from runs`);
      expect((await memories(agent.id)).items[0]).toMatchObject({
        content: 'ficou',
        sourceRun: null,
      });
    });
  });
});
