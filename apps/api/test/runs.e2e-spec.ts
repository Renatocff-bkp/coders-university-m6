// E2E das execuções (spec 002, CA6–CA20). Usam um AgentRunner falso: nenhum
// provedor real é chamado (RNF2). Precisam do Postgres do projeto no ar:
// `bun run infra:up`. Rodam no banco `<nome>_test` (test/global-setup.e2e.ts).
import { Logger, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { AppModule } from '../src/app.module.js';
import { RunSweeper } from '../src/modules/runs/run-sweeper.js';
import { Clock } from '../src/modules/runs/run.clock.js';
import { RunExecutor } from '../src/modules/runs/run.executor.js';
import { RunScheduler } from '../src/modules/runs/run.scheduler.js';
import {
  RUNS_CONFIG,
  type RunsConfig,
} from '../src/modules/runs/runs.config.js';
import {
  DATABASE,
  type Database,
} from '../src/shared/database/database.module.js';
import {
  AGENT_RUNNER,
  AgentRunError,
  type AgentRunRequest,
  type AgentRunResult,
} from '../src/shared/mastra/agent-runner.js';
import { restoreProviderKeys, useProviderKeys } from './provider-keys.js';

const MISSING_ID = '00000000-0000-4000-8000-000000000000';

const payload = {
  name: 'Resumidor',
  instructions: 'Resuma.',
  model: 'anthropic/claude-haiku-5-5',
};

const okResult: AgentRunResult = {
  text: 'ok',
  finishReason: 'stop',
  usage: { inputTokens: 1000, outputTokens: 500, totalTokens: 1500 },
  steps: [
    {
      type: 'model',
      phase: 'reason',
      iteration: 1,
      text: 'ok',
      usage: { inputTokens: 1000, outputTokens: 500, totalTokens: 1500 },
      finishReason: 'stop',
    },
  ],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('Runs (e2e)', () => {
  let app: INestApplication<App>;
  let db: Database;
  let executor: RunExecutor;
  let scheduler: RunScheduler;
  let sweeper: RunSweeper;
  let fixedNow: Date | null = null;

  const runner = {
    run: vi.fn<(request: AgentRunRequest) => Promise<AgentRunResult>>(),
  };
  const config: RunsConfig = {
    timeoutMs: 300_000,
    maxConcurrency: 4,
    maxChainDepth: 2,
    maxPlanRounds: 2,
    timersEnabled: false,
  };
  const clock = { now: () => fixedNow ?? new Date() };

  const http = () => request(app.getHttpServer());
  const createAgent = async (body: object = {}) => {
    const { body: agent } = await http()
      .post('/agents')
      .send({ ...payload, ...body })
      .expect(201);
    return agent as { id: string; currentVersion: number };
  };
  const startRun = (agentId: string, body: object = {}) =>
    http().post(`/agents/${agentId}/runs`).send(body);
  const getRun = async (runId: string) =>
    (await http().get(`/runs/${runId}`).expect(200)).body;
  const countRuns = async () => {
    const result = await db.execute<{ total: number }>(
      sql`select count(*)::int as total from runs`,
    );
    return result.rows[0].total;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AGENT_RUNNER)
      .useValue(runner)
      .overrideProvider(RUNS_CONFIG)
      .useValue(config)
      .overrideProvider(Clock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    db = app.get<Database>(DATABASE);
    executor = app.get(RunExecutor);
    scheduler = app.get(RunScheduler);
    sweeper = app.get(RunSweeper);
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE agents CASCADE`);
    useProviderKeys();
    fixedNow = null;
    Object.assign(config, { timeoutMs: 300_000, maxConcurrency: 4 });
    runner.run.mockReset();
    runner.run.mockResolvedValue(okResult);
  });

  afterEach(async () => {
    await executor.idle();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    restoreProviderKeys();
    await app.close();
  });

  describe('POST /agents/:id/runs', () => {
    it('CA6: responde 202 na fila e a Run chega a succeeded', async () => {
      const agent = await createAgent();
      const started = Date.now();
      const { body } = await startRun(agent.id, { input: 'Olá' }).expect(202);
      expect(Date.now() - started).toBeLessThan(300);
      expect(body).toMatchObject({
        status: 'queued',
        trigger: 'manual',
        version: 1,
        inputPreview: 'Olá',
        outputPreview: null,
        scheduledFor: null,
      });

      await executor.idle();
      const run = await getRun(body.id);
      expect(run).toMatchObject({
        status: 'succeeded',
        input: 'Olá',
        output: 'ok',
        finishReason: 'stop',
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
        // haiku-5-5: 1000 × 0,10/1M + 500 × 0,50/1M
        costUsd: 0.00035,
        version: agent.currentVersion,
        model: payload.model,
        agent: { id: agent.id, name: payload.name },
        error: null,
      });
      expect(run.durationMs).toEqual(expect.any(Number));
      expect(run.startedAt).toEqual(expect.any(String));
      expect(run.finishedAt).toEqual(expect.any(String));
      expect(run.steps).toEqual([
        {
          index: 0,
          type: 'model',
          text: 'ok',
          inputTokens: 1000,
          outputTokens: 500,
          finishReason: 'stop',
          phase: 'reason',
          iteration: 1,
        },
      ]);
      expect(runner.run).toHaveBeenCalledWith(
        expect.objectContaining({
          agentId: agent.id,
          input: 'Olá',
          version: expect.objectContaining({
            number: 1,
            instructions: payload.instructions,
            model: payload.model,
          }),
        }),
      );
    });

    it.each([
      ['sem corpo', undefined],
      ['sem input', {}],
      ['só espaços', { input: '   ' }],
    ])('CA7: %s usa a entrada padrão', async (_, body) => {
      const agent = await createAgent();
      const req = http().post(`/agents/${agent.id}/runs`);
      const { body: run } = await (body ? req.send(body) : req).expect(202);
      expect((await getRun(run.id)).input).toBe(
        'Execute sua tarefa conforme as suas instruções.',
      );
    });

    it('400 para input acima de 20.000 caracteres ou campo desconhecido', async () => {
      const agent = await createAgent();
      const { body } = await startRun(agent.id, {
        input: 'a'.repeat(20_001),
      }).expect(400);
      expect(body.issues[0].path).toBe('input');
      await startRun(agent.id, { prompt: 'x' }).expect(400);
      await http().post('/agents/abc/runs').send({}).expect(400);
      expect(await countRuns()).toBe(0);
    });

    it('404 para agente inexistente', async () => {
      await startRun(MISSING_ID).expect(404);
    });

    it('CA8: recusa arquivado, manual desligado, modelo fora da lista e sem chave', async () => {
      const archived = await createAgent({ name: 'Arquivado' });
      await http().delete(`/agents/${archived.id}`).expect(204);
      await startRun(archived.id).expect(409);

      const disabled = await createAgent({
        name: 'Desligado',
        triggers: { endpoint: { enabled: false } },
      });
      const refusedDisabled = await startRun(disabled.id).expect(422);
      expect(refusedDisabled.body).toMatchObject({
        message: 'A execução manual está desligada para este agente.',
        reason: 'endpoint_disabled',
      });

      const retired = await createAgent({ name: 'Aposentado' });
      await db.execute(
        sql`update agent_versions set model = 'openai/gpt-4o' where agent_id = ${retired.id}`,
      );
      const refusedModel = await startRun(retired.id).expect(422);
      expect(refusedModel.body.message).toBe(
        'O modelo deste agente não está mais disponível. Escolha outro antes de executar.',
      );

      const noKey = await createAgent({ name: 'Sem chave' });
      useProviderKeys({});
      const refusedKey = await startRun(noKey.id).expect(422);
      expect(refusedKey.body.message).toBe(
        'A chave do provedor Anthropic não está configurada na API.',
      );

      expect(await countRuns()).toBe(0);
    });

    it('CA9: Run na fila executa a versão em que foi criada', async () => {
      config.maxConcurrency = 1;
      const gate = deferred<AgentRunResult>();
      runner.run.mockImplementationOnce(() => gate.promise);
      const agent = await createAgent();
      await startRun(agent.id).expect(202);
      const { body: second } = await startRun(agent.id).expect(202);

      await http()
        .patch(`/agents/${agent.id}`)
        .send({ instructions: 'Instruções da v2.' })
        .expect(200);
      gate.resolve(okResult);
      await executor.idle();

      const run = await getRun(second.id);
      expect(run).toMatchObject({ status: 'succeeded', version: 1 });
      expect(runner.run).toHaveBeenLastCalledWith(
        expect.objectContaining({
          version: expect.objectContaining({
            number: 1,
            instructions: payload.instructions,
          }),
        }),
      );
    });

    it('CA10: erro de autenticação vira mensagem segura, sem a chave', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn');
      runner.run.mockRejectedValue(
        new AgentRunError(
          'auth',
          'AI_APICallError (401): Incorrect API key provided: sk-test-123',
        ),
      );
      const agent = await createAgent();
      const { body } = await startRun(agent.id).expect(202);
      await executor.idle();

      const { text } = await http().get(`/runs/${body.id}`).expect(200);
      const run = JSON.parse(text);
      expect(run).toMatchObject({
        status: 'failed',
        error: 'O provedor recusou a chave configurada.',
        output: null,
      });
      expect(text).not.toContain('sk-test-123');
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).toContain('run.provider_error');
      expect(logged).not.toContain('sk-test-123');
    });

    it('CA11: runner que não responde falha por timeout e recebe o abort', async () => {
      config.timeoutMs = 100;
      let signal: AbortSignal | undefined;
      runner.run.mockImplementation((req) => {
        signal = req.signal;
        return new Promise(() => {});
      });
      const agent = await createAgent();
      const { body } = await startRun(agent.id).expect(202);
      await executor.idle();

      expect(await getRun(body.id)).toMatchObject({
        status: 'failed',
        error: 'A execução passou do tempo limite de 1 segundo.',
      });
      expect(signal?.aborted).toBe(true);
    });

    it('timeout no meio do loop encerra o estado atual em failed', async () => {
      config.timeoutMs = 100;
      runner.run.mockImplementation((req) => {
        req.onProgress?.({
          state: 'reasoning',
          iteration: 1,
          objective: 'x',
          goalStatus: 'pending',
          progress: '',
        });
        return new Promise(() => {});
      });
      const agent = await createAgent();
      const { body } = await startRun(agent.id).expect(202);
      await executor.idle();

      const run = await getRun(body.id);
      expect(run.status).toBe('failed');
      expect(run.loop).toMatchObject({ state: 'failed', objective: 'x' });
    });

    it('CA12: respeita RUN_MAX_CONCURRENCY', async () => {
      config.maxConcurrency = 2;
      let running = 0;
      let peak = 0;
      runner.run.mockImplementation(async () => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 50));
        running -= 1;
        return okResult;
      });
      const agent = await createAgent();
      const ids = (
        await Promise.all([1, 2, 3].map(() => startRun(agent.id).expect(202)))
      ).map((r) => r.body.id as string);

      await vi.waitFor(() => expect(executor.stats().running).toBe(2));
      expect(executor.stats().queued).toBe(1);
      await executor.idle();

      expect(peak).toBe(2);
      for (const id of ids) {
        expect((await getRun(id)).status).toBe('succeeded');
      }
    });
  });

  describe('cron', () => {
    const cronAgent = (body: object = {}) =>
      createAgent({
        triggers: {
          cron: {
            enabled: true,
            expression: '0 9 * * *',
            timezone: 'America/Sao_Paulo',
          },
        },
        ...body,
      });
    const firedAt = new Date('2026-12-07T12:00:30.000Z');

    it('CA13: o disparo cria a Run de cron com a entrada no fuso do agente', async () => {
      const agent = await cronAgent();
      await scheduler.fire(agent.id, firedAt);
      await executor.idle();

      const { body } = await http().get(`/agents/${agent.id}/runs`).expect(200);
      expect(body.total).toBe(1);
      expect(body.items[0]).toMatchObject({
        trigger: 'cron',
        status: 'succeeded',
        version: 1,
        scheduledFor: '2026-12-07T12:00:00.000Z',
      });
      expect((await getRun(body.items[0].id)).input).toBe(
        'Execução agendada de 07/12/2026 09:00 (America/Sao_Paulo).',
      );
    });

    it('CA14: dois disparos do mesmo horário criam uma única Run', async () => {
      const agent = await cronAgent();
      runner.run.mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve(okResult), 20)),
      );
      await Promise.all([
        scheduler.fire(agent.id, firedAt),
        scheduler.fire(agent.id, new Date('2026-12-07T12:00:05.000Z')),
      ]);
      await executor.idle();
      // Mesmo depois de terminar, o índice único segura o horário.
      await scheduler.fire(agent.id, firedAt);
      await executor.idle();
      expect(await countRuns()).toBe(1);
    });

    it('CA15: pula o disparo se já há Run ativa, com warn', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn');
      const gate = deferred<AgentRunResult>();
      runner.run.mockImplementationOnce(() => gate.promise);
      const agent = await cronAgent();
      await startRun(agent.id).expect(202);
      await vi.waitFor(() => expect(executor.stats().running).toBe(1));

      await scheduler.fire(agent.id, firedAt);
      expect(await countRuns()).toBe(1);
      expect(JSON.stringify(warn.mock.calls)).toContain('active_run');
      gate.resolve(okResult);
    });

    it('CA16: jobs acompanham criar, editar, desligar e arquivar', async () => {
      const job = (agentId: string) =>
        scheduler.scheduled().find((s) => s.agentId === agentId);

      const agent = await cronAgent();
      await vi.waitFor(() =>
        expect(job(agent.id)).toEqual({
          agentId: agent.id,
          expression: '0 9 * * *',
          timezone: 'America/Sao_Paulo',
        }),
      );

      await http()
        .patch(`/agents/${agent.id}`)
        .send({ triggers: { cron: { expression: '30 8 * * 1-5' } } })
        .expect(200);
      await vi.waitFor(() =>
        expect(job(agent.id)?.expression).toBe('30 8 * * 1-5'),
      );

      await http()
        .patch(`/agents/${agent.id}`)
        .send({ triggers: { cron: { enabled: false } } })
        .expect(200);
      await vi.waitFor(() => expect(job(agent.id)).toBeUndefined());

      // Mudança feita por "outra instância": só o sync de 60 s enxerga.
      await db.execute(
        sql`update agent_configs set cron_enabled = true where agent_id = ${agent.id}`,
      );
      await scheduler.sync();
      expect(job(agent.id)?.expression).toBe('30 8 * * 1-5');

      await http().delete(`/agents/${agent.id}`).expect(204);
      await vi.waitFor(() => expect(job(agent.id)).toBeUndefined());

      // Disparo atrasado de um job já removido não cria Run.
      await scheduler.fire(agent.id, firedAt);
      expect(await countRuns()).toBe(0);
    });

    it('CA17: sem chave, o disparo cria a Run já failed', async () => {
      const agent = await cronAgent();
      useProviderKeys({});
      await scheduler.fire(agent.id, firedAt);

      const { body } = await http().get(`/agents/${agent.id}/runs`).expect(200);
      expect(body.items[0]).toMatchObject({
        trigger: 'cron',
        status: 'failed',
        error: 'A chave do provedor Anthropic não está configurada na API.',
      });
      expect(runner.run).not.toHaveBeenCalled();
    });

    it('cron com execução manual desligada continua disparando', async () => {
      const agent = await cronAgent({
        triggers: {
          endpoint: { enabled: false },
          cron: { enabled: true, expression: '0 9 * * *' },
        },
      });
      await scheduler.fire(agent.id, firedAt);
      await executor.idle();
      expect(await countRuns()).toBe(1);
    });
  });

  describe('consulta', () => {
    it('CA18: lista paginada, mais nova primeiro, com prévias, e detalhe completo', async () => {
      const agent = await createAgent();
      const longInput = `${'linha\n'.repeat(5)}${'x'.repeat(500)}`;
      const { body: first } = await startRun(agent.id, {
        input: longInput,
      }).expect(202);
      await executor.idle();
      for (let i = 0; i < 21; i += 1) {
        await startRun(agent.id, { input: `Entrada ${i}` }).expect(202);
      }
      await executor.idle();
      await http().delete(`/agents/${agent.id}`).expect(204);

      const page1 = await http().get(`/agents/${agent.id}/runs`).expect(200);
      expect(page1.body).toMatchObject({ total: 22, limit: 20, offset: 0 });
      expect(page1.body.items).toHaveLength(20);
      expect(page1.body.items[0].inputPreview).toBe('Entrada 20');
      const page2 = await http()
        .get(`/agents/${agent.id}/runs?offset=20`)
        .expect(200);
      expect(page2.body.items).toHaveLength(2);
      const oldest = page2.body.items[1];
      expect(oldest.id).toBe(first.id);
      expect(oldest.inputPreview.length).toBeLessThanOrEqual(160);
      // Quebras mantidas para a tela entender o markdown; espaços compactados.
      expect(oldest.inputPreview.startsWith('linha\nlinha\n')).toBe(true);
      expect(oldest.outputPreview).toBe('ok');

      const run = await getRun(first.id);
      expect(run.input).toBe(longInput);
      expect(run.agent).toEqual({ id: agent.id, name: payload.name });

      await http().get(`/agents/${agent.id}/runs?limit=101`).expect(400);
      await http().get(`/agents/${MISSING_ID}/runs`).expect(404);
      await http().get(`/runs/${MISSING_ID}`).expect(404);
      await http().get('/runs/abc').expect(400);
    });
  });

  it('CA19: a varredura encerra órfãs e não toca Runs terminadas', async () => {
    const agent = await createAgent();
    const { body: done } = await startRun(agent.id).expect(202);
    await executor.idle();
    const [{ id: versionId }] = (
      await db.execute<{ id: string }>(
        sql`select id from agent_versions where agent_id = ${agent.id}`,
      )
    ).rows;
    const orphan = await db.execute<{ id: string }>(sql`
      insert into runs (agent_id, agent_version_id, trigger, status, input, started_at, created_at, queued_at)
      values
        (${agent.id}, ${versionId}, 'manual', 'running', 'x', now() - interval '10 minutes', now() - interval '10 minutes', now() - interval '10 minutes'),
        (${agent.id}, ${versionId}, 'manual', 'queued', 'x', null, now() - interval '20 minutes', now() - interval '20 minutes'),
        (${agent.id}, ${versionId}, 'manual', 'running', 'x', now() - interval '1 minute', now() - interval '1 minute', now() - interval '1 minute')
      returning id`);
    const [oldRunning, oldQueued, recent] = orphan.rows.map((r) => r.id);

    await db.execute(
      sql`update runs set loop_state = 'reasoning', objective = 'x', goal_status = 'pending', goal_progress = '' where id = ${oldRunning}`,
    );

    const swept = await sweeper.sweep();

    expect(swept.sort()).toEqual([oldRunning, oldQueued].sort());
    for (const id of [oldRunning, oldQueued]) {
      expect(await getRun(id)).toMatchObject({
        status: 'failed',
        error:
          'A execução foi interrompida (a API reiniciou ou a instância caiu).',
      });
    }
    expect((await getRun(recent)).status).toBe('running');
    // Órfã que estava no meio do loop não fica presa num estado intermediário;
    // Runs sem loop seguem sem estado.
    expect((await getRun(oldQueued)).loop).toBeNull();
    expect((await getRun(oldRunning)).loop).toMatchObject({ state: 'failed' });
    expect((await getRun(done.id)).status).toBe('succeeded');
    await db.execute(sql`delete from runs where id = ${recent}`);
  });

  it('sem pulso há mais de 45 s, a Run é órfã mesmo dentro do prazo', async () => {
    const agent = await createAgent();
    const [{ id: versionId }] = (
      await db.execute<{ id: string }>(
        sql`select id from agent_versions where agent_id = ${agent.id}`,
      )
    ).rows;
    // Todas começaram há 1 minuto (bem dentro do timeout de 5 min).
    const inserted = await db.execute<{ id: string }>(sql`
      insert into runs (agent_id, agent_version_id, trigger, status, input, started_at, queued_at, heartbeat_at)
      values
        (${agent.id}, ${versionId}, 'manual', 'running', 'x', now() - interval '1 minute', now() - interval '1 minute', now() - interval '50 seconds'),
        (${agent.id}, ${versionId}, 'manual', 'queued', 'x', null, now() - interval '1 minute', now() - interval '50 seconds'),
        (${agent.id}, ${versionId}, 'manual', 'running', 'x', now() - interval '1 minute', now() - interval '1 minute', now() - interval '5 seconds'),
        (${agent.id}, ${versionId}, 'manual', 'waiting_input', 'x', now() - interval '1 minute', now() - interval '1 minute', now() - interval '50 seconds')
      returning id`);
    const [deadRunning, deadQueued, alive, waiting] = inserted.rows.map(
      (r) => r.id,
    );

    const swept = await sweeper.sweep();

    expect(swept.sort()).toEqual([deadRunning, deadQueued].sort());
    expect((await getRun(deadRunning)).status).toBe('failed');
    expect((await getRun(alive)).status).toBe('running');
    expect((await getRun(waiting)).status).toBe('waiting_input');
    await db.execute(sql`delete from runs where id in (${alive}, ${waiting})`);
  });

  it('a Run nasce com pulso e o executor o renova enquanto ela roda', async () => {
    const gate = deferred<AgentRunResult>();
    const seen = deferred<void>();
    runner.run.mockImplementationOnce(() => {
      seen.resolve();
      return gate.promise;
    });
    const agent = await createAgent();
    const { body } = await startRun(agent.id).expect(202);
    const heartbeatOf = async () =>
      (
        await db.execute<{ heartbeat_at: Date | null }>(
          sql`select heartbeat_at from runs where id = ${body.id}`,
        )
      ).rows[0].heartbeat_at;

    await seen.promise;
    expect(await heartbeatOf()).not.toBeNull();
    await db.execute(
      sql`update runs set heartbeat_at = now() - interval '1 hour' where id = ${body.id}`,
    );
    await executor.heartbeat();
    const renewed = await heartbeatOf();
    expect(Date.now() - new Date(renewed!).getTime()).toBeLessThan(10_000);
    expect(await sweeper.sweep()).toEqual([]);

    gate.resolve(okResult);
    await executor.idle();
    expect((await getRun(body.id)).status).toBe('succeeded');
  });

  it('CA20: runnable traz o motivo certo, na ordem de precedência', async () => {
    const reason = async (id: string) =>
      (await http().get(`/agents/${id}`).expect(200)).body.runnable;

    const ok = await createAgent({ name: 'Ok' });
    expect(await reason(ok.id)).toEqual({ manual: true, reason: null });

    useProviderKeys({});
    expect(await reason(ok.id)).toEqual({
      manual: false,
      reason: 'provider_key_missing',
    });

    const retired = await createAgent({ name: 'Aposentado' });
    await db.execute(
      sql`update agent_versions set model = 'openai/gpt-4o' where agent_id = ${retired.id}`,
    );
    expect((await reason(retired.id)).reason).toBe('model_not_allowed');

    const disabled = await createAgent({
      name: 'Desligado',
      triggers: { endpoint: { enabled: false } },
    });
    expect((await reason(disabled.id)).reason).toBe('endpoint_disabled');

    await http().delete(`/agents/${disabled.id}`).expect(204);
    expect((await reason(disabled.id)).reason).toBe('archived');

    useProviderKeys({ openai: true });
    const openai = await createAgent({
      name: 'OpenAI',
      model: 'openai/gpt-5.6-luna',
    });
    expect((await reason(openai.id)).reason).toBeNull();
    expect((await reason(ok.id)).reason).toBe('provider_key_missing');
  });

  describe('trigger Agent e tools', () => {
    const chainTo = (targetAgentId: string) => ({
      triggers: { agent: { enabled: true, targetAgentId } },
    });

    it('ao terminar com sucesso, dispara o agente alvo com a saída como entrada', async () => {
      const target = await createAgent({ name: 'Revisor' });
      const source = await createAgent({
        name: 'Escritor',
        ...chainTo(target.id),
      });

      const { body: detail } = await http()
        .get(`/agents/${source.id}`)
        .expect(200);
      expect(detail.triggers.agent).toEqual({
        enabled: true,
        targetAgentId: target.id,
        target: { id: target.id, name: 'Revisor', status: 'active' },
      });

      runner.run.mockResolvedValueOnce({
        ...okResult,
        text: 'rascunho pronto',
      });
      const { body: first } = await startRun(source.id).expect(202);
      await executor.idle();

      const { body: page } = await http()
        .get(`/agents/${target.id}/runs`)
        .expect(200);
      expect(page.total).toBe(1);
      const chained = await getRun(page.items[0].id);
      expect(chained).toMatchObject({
        trigger: 'agent',
        status: 'succeeded',
        input: 'rascunho pronto',
        parentRunId: first.id,
        chainDepth: 1,
      });
      expect((await getRun(first.id)).chainDepth).toBe(0);
    });

    it('a Run de origem rastreia quem acionou, o que enviou e o que voltou', async () => {
      const target = await createAgent({ name: 'Revisor' });
      const source = await createAgent({
        name: 'Escritor',
        ...chainTo(target.id),
      });
      const gate = deferred<AgentRunResult>();
      runner.run
        .mockResolvedValueOnce({ ...okResult, text: 'rascunho pronto' })
        .mockImplementationOnce(() => gate.promise);
      const { body: first } = await startRun(source.id).expect(202);

      // Enquanto o Revisor roda: acionado, com a entrada, sem retorno ainda.
      await vi.waitFor(async () => {
        const { handoffs } = await getRun(first.id);
        expect(handoffs).toHaveLength(1);
        expect(handoffs[0].status).toBe('running');
      });
      const pending = await getRun(first.id);
      expect(pending.handoffs[0]).toMatchObject({
        agent: { id: target.id, name: 'Revisor' },
        input: 'rascunho pronto',
        output: null,
        finishedAt: null,
      });

      gate.resolve({ ...okResult, text: 'revisado' });
      await executor.idle();
      const done = await getRun(first.id);
      expect(done.parentRun).toBeNull();
      expect(done.handoffs).toEqual([
        {
          runId: expect.any(String),
          agent: { id: target.id, name: 'Revisor' },
          status: 'succeeded',
          input: 'rascunho pronto',
          output: 'revisado',
          error: null,
          createdAt: expect.any(String),
          startedAt: expect.any(String),
          finishedAt: expect.any(String),
        },
      ]);
      const child = await getRun(done.handoffs[0].runId);
      expect(child.parentRun).toEqual({
        id: first.id,
        agent: { id: source.id, name: 'Escritor' },
      });
      expect(child.handoffs).toEqual([]);
    });

    it('alvo bloqueado aparece como acionamento que falhou, com o motivo', async () => {
      // Só a Anthropic tem chave nos e2e: o alvo da OpenAI nasce failed.
      const target = await createAgent({
        name: 'Sem chave',
        model: 'openai/gpt-5.5',
      });
      const source = await createAgent({
        name: 'Escritor',
        ...chainTo(target.id),
      });
      runner.run.mockResolvedValueOnce({ ...okResult, text: 'rascunho' });
      const { body: first } = await startRun(source.id).expect(202);
      await executor.idle();
      const { handoffs } = await getRun(first.id);
      expect(handoffs).toEqual([
        expect.objectContaining({
          agent: { id: target.id, name: 'Sem chave' },
          status: 'failed',
          input: 'rascunho',
          output: null,
          error: expect.stringContaining('OpenAI'),
        }),
      ]);
    });

    it('um ciclo A → B → A para no limite de profundidade', async () => {
      const a = await createAgent({ name: 'A' });
      const b = await createAgent({ name: 'B', ...chainTo(a.id) });
      await http().patch(`/agents/${a.id}`).send(chainTo(b.id)).expect(200);

      await startRun(a.id).expect(202);
      await executor.idle();
      // maxChainDepth = 2: profundidades 0, 1 e 2.
      expect(await countRuns()).toBe(3);
    });

    it('Run que falha não dispara o alvo', async () => {
      const target = await createAgent({ name: 'Revisor' });
      const source = await createAgent({
        name: 'Escritor',
        ...chainTo(target.id),
      });
      runner.run.mockRejectedValueOnce(new AgentRunError('unknown', 'boom'));
      await startRun(source.id).expect(202);
      await executor.idle();
      expect(await countRuns()).toBe(1);
    });

    it('alvo arquivado depois é ignorado no disparo', async () => {
      const target = await createAgent({ name: 'Revisor' });
      const source = await createAgent({
        name: 'Escritor',
        ...chainTo(target.id),
      });
      await http().delete(`/agents/${target.id}`).expect(204);
      await startRun(source.id).expect(202);
      await executor.idle();
      expect(await countRuns()).toBe(1);
    });

    it('recusa alvo arquivado, inexistente ou o próprio agente', async () => {
      const archived = await createAgent({ name: 'Velho' });
      await http().delete(`/agents/${archived.id}`).expect(204);
      const self = await createAgent({ name: 'Eu' });

      for (const [id, body] of [
        [self.id, chainTo(archived.id)],
        [self.id, chainTo(MISSING_ID)],
        [self.id, chainTo(self.id)],
        [self.id, { triggers: { agent: { enabled: true } } }],
      ] as const) {
        const { body: error } = await http()
          .patch(`/agents/${id}`)
          .send(body)
          .expect(400);
        expect(error.issues.map((i: { path: string }) => i.path)).toEqual([
          'triggers.agent.targetAgentId',
        ]);
      }
    });

    it('tools ficam na versão e chegam ao runner', async () => {
      const agent = await createAgent({ tools: ['shell', 'google_search'] });
      const { body: created } = await http()
        .get(`/agents/${agent.id}`)
        .expect(200);
      expect(created.tools).toEqual(['shell', 'google_search']);

      const { body: edited } = await http()
        .patch(`/agents/${agent.id}`)
        .send({ tools: ['cursor'] })
        .expect(200);
      expect(edited.currentVersion).toBe(2);
      const { body: v1 } = await http()
        .get(`/agents/${agent.id}/versions/1`)
        .expect(200);
      expect(v1.tools).toEqual(['shell', 'google_search']);

      await startRun(agent.id).expect(202);
      await executor.idle();
      expect(runner.run).toHaveBeenCalledWith(
        expect.objectContaining({
          version: expect.objectContaining({ number: 2, tools: ['cursor'] }),
        }),
      );

      const { body: error } = await http()
        .patch(`/agents/${agent.id}`)
        .send({ tools: ['ftp'] })
        .expect(400);
      expect(error.issues[0].path).toBe('tools');
    });
  });

  describe('loop: estado atual, objetivo e transições', () => {
    it('objetivo versiona com o agente e chega ao runner', async () => {
      const agent = await createAgent({ objective: '  Entregar 3 tópicos  ' });
      const { body: created } = await http()
        .get(`/agents/${agent.id}`)
        .expect(200);
      expect(created.objective).toBe('Entregar 3 tópicos');

      const { body: edited } = await http()
        .patch(`/agents/${agent.id}`)
        .send({ objective: 'Entregar 5 tópicos' })
        .expect(200);
      expect(edited.currentVersion).toBe(2);
      const { body: v1 } = await http()
        .get(`/agents/${agent.id}/versions/1`)
        .expect(200);
      expect(v1.objective).toBe('Entregar 3 tópicos');

      await startRun(agent.id).expect(202);
      await executor.idle();
      expect(runner.run).toHaveBeenCalledWith(
        expect.objectContaining({
          version: expect.objectContaining({
            number: 2,
            objective: 'Entregar 5 tópicos',
          }),
        }),
      );
    });

    it('temperatura e modo de execução versionam e chegam ao runner', async () => {
      const agent = await createAgent({
        temperature: 0.7,
        executionMode: 'single_shot',
      });
      const { body: created } = await http()
        .get(`/agents/${agent.id}`)
        .expect(200);
      expect(created).toMatchObject({
        temperature: 0.7,
        executionMode: 'single_shot',
        currentVersion: 1,
      });

      // Mudar a temperatura cria versão; null volta ao padrão do provedor.
      const { body: edited } = await http()
        .patch(`/agents/${agent.id}`)
        .send({ temperature: null, executionMode: 'loop' })
        .expect(200);
      expect(edited).toMatchObject({
        temperature: null,
        executionMode: 'loop',
        currentVersion: 2,
      });
      const { body: v1 } = await http()
        .get(`/agents/${agent.id}/versions/1`)
        .expect(200);
      expect(v1).toMatchObject({
        temperature: 0.7,
        executionMode: 'single_shot',
      });
      const { body: versions } = await http()
        .get(`/agents/${agent.id}/versions`)
        .expect(200);
      expect(versions.items[1]).toMatchObject({
        number: 1,
        temperature: 0.7,
        executionMode: 'single_shot',
      });

      await http()
        .patch(`/agents/${agent.id}`)
        .send({ temperature: 1.234 })
        .expect(200);
      await startRun(agent.id).expect(202);
      await executor.idle();
      expect(runner.run).toHaveBeenLastCalledWith(
        expect.objectContaining({
          version: expect.objectContaining({
            number: 3,
            temperature: 1.23,
            executionMode: 'loop',
          }),
        }),
      );
    });

    it('recusa temperatura fora de 0 a 2 e modo desconhecido', async () => {
      const agent = await createAgent();
      await http()
        .patch(`/agents/${agent.id}`)
        .send({ temperature: 2.5 })
        .expect(400);
      await http()
        .patch(`/agents/${agent.id}`)
        .send({ temperature: -0.1 })
        .expect(400);
      await http()
        .patch(`/agents/${agent.id}`)
        .send({ executionMode: 'turbo' })
        .expect(400);
      const { body } = await http().get(`/agents/${agent.id}`).expect(200);
      expect(body).toMatchObject({
        temperature: null,
        executionMode: 'loop',
        currentVersion: 1,
      });
    });

    it('grava o estado atual ao vivo e, no fim, o objetivo e as transições', async () => {
      const gate = deferred<void>();
      const seen = deferred<void>();
      runner.run.mockImplementationOnce(async (req) => {
        req.onProgress?.({
          state: 'acting',
          iteration: 1,
          objective: 'Resumir',
          goalStatus: 'in_progress',
          progress: 'lendo a entrada',
        });
        seen.resolve();
        await gate.promise;
        return {
          ...okResult,
          finishReason: 'goal_achieved',
          loop: {
            state: 'completed',
            objective: 'Resumir',
            goalStatus: 'achieved',
            progress: 'resumo pronto',
            transitions: [
              {
                index: 0,
                from: 'idle',
                to: 'perceiving',
                event: 'start',
                iteration: 1,
                reason: 'Início',
              },
              {
                index: 1,
                from: 'perceiving',
                to: 'reasoning',
                event: 'perceived',
                iteration: 1,
                reason: 'Percepção pronta',
              },
              {
                index: 2,
                from: 'reasoning',
                to: 'completed',
                event: 'answered',
                iteration: 1,
                reason: 'Objetivo alcançado',
              },
            ],
          },
        };
      });
      const agent = await createAgent();
      const { body } = await startRun(agent.id).expect(202);

      await seen.promise;
      await vi.waitFor(async () => {
        const running = await getRun(body.id);
        expect(running.loop).toEqual({
          state: 'acting',
          objective: 'Resumir',
          goalStatus: 'in_progress',
          progress: 'lendo a entrada',
        });
      });

      gate.resolve();
      await executor.idle();
      const run = await getRun(body.id);
      expect(run.loop).toEqual({
        state: 'completed',
        objective: 'Resumir',
        goalStatus: 'achieved',
        progress: 'resumo pronto',
      });
      expect(run.transitions.map((t: { event: string }) => t.event)).toEqual([
        'start',
        'perceived',
        'answered',
      ]);
      expect(run.transitions[2]).toEqual({
        index: 2,
        from: 'reasoning',
        to: 'completed',
        event: 'answered',
        iteration: 1,
        reason: 'Objetivo alcançado',
      });
    });

    it('Runs sem loop seguem com loop nulo e sem transições', async () => {
      const agent = await createAgent();
      const { body } = await startRun(agent.id).expect(202);
      await executor.idle();
      const run = await getRun(body.id);
      expect(run.loop).toBeNull();
      expect(run.transitions).toEqual([]);
    });
  });

  describe('perguntas ao usuário', () => {
    const questions = [
      { question: 'Qual banco de dados?', options: ['PostgreSQL', 'MySQL'] },
      { question: 'Qual o nome da tabela?', options: [] },
    ];
    const checkpoint = { version: 1, iteration: 1, history: [] };
    const pausedResult: AgentRunResult = {
      ...okResult,
      text: '',
      pause: { questions, checkpoint },
      loop: {
        state: 'waiting_user',
        objective: 'Gerar o script',
        goalStatus: 'in_progress',
        progress: 'falta saber o banco',
        transitions: [
          {
            index: 0,
            from: 'idle',
            to: 'perceiving',
            event: 'start',
            iteration: 1,
            reason: 'início',
          },
          {
            index: 1,
            from: 'perceiving',
            to: 'reasoning',
            event: 'perceived',
            iteration: 1,
            reason: 'percebeu',
          },
          {
            index: 2,
            from: 'reasoning',
            to: 'waiting_user',
            event: 'asked',
            iteration: 1,
            reason: 'Perguntou ao usuário',
          },
        ],
      },
    };
    const answer = (runId: string, answers: unknown) =>
      http().post(`/runs/${runId}/answers`).send({ answers });

    const pauseRun = async (agentId: string) => {
      runner.run.mockResolvedValueOnce(pausedResult);
      const { body } = await startRun(agentId, { input: 'gere o SQL' }).expect(
        202,
      );
      await executor.idle();
      return body.id as string;
    };

    it('pausa em waiting_input com as perguntas e retoma com as respostas', async () => {
      const agent = await createAgent();
      const runId = await pauseRun(agent.id);

      const paused = await getRun(runId);
      expect(paused).toMatchObject({
        status: 'waiting_input',
        output: null,
        finishedAt: null,
        loop: { state: 'waiting_user', progress: 'falta saber o banco' },
      });
      expect(paused.startedAt).not.toBeNull();
      expect(paused.questions).toEqual([
        {
          round: 1,
          index: 0,
          question: 'Qual banco de dados?',
          options: ['PostgreSQL', 'MySQL'],
          answer: null,
          answeredAt: null,
        },
        {
          round: 1,
          index: 1,
          question: 'Qual o nome da tabela?',
          options: [],
          answer: null,
          answeredAt: null,
        },
      ]);

      runner.run.mockResolvedValueOnce({
        ...okResult,
        text: 'select * from agentes',
        steps: [{ ...okResult.steps[0], iteration: 2 }],
      });
      const { body: queued } = await answer(runId, [
        'PostgreSQL',
        '  agentes  ',
      ]).expect(202);
      expect(queued.status).toBe('queued');
      await executor.idle();

      expect(runner.run).toHaveBeenLastCalledWith(
        expect.objectContaining({
          input: 'gere o SQL',
          resume: {
            checkpoint,
            answers: ['PostgreSQL', 'agentes'],
            approval: null,
          },
        }),
      );
      const run = await getRun(runId);
      expect(run).toMatchObject({
        status: 'succeeded',
        output: 'select * from agentes',
        startedAt: paused.startedAt,
      });
      expect(run.finishedAt).not.toBeNull();
      expect(run.questions.map((q: { answer: string }) => q.answer)).toEqual([
        'PostgreSQL',
        'agentes',
      ]);
      expect(run.questions[0].answeredAt).not.toBeNull();
      // Os passos da retomada continuam a numeração.
      expect(run.steps.map((s: { index: number }) => s.index)).toEqual([0, 1]);
    });

    it('recusa responder Run que não espera, contagem errada ou resposta vazia', async () => {
      const agent = await createAgent();
      const { body: done } = await startRun(agent.id).expect(202);
      await executor.idle();
      const notWaiting = await answer(done.id, ['x']).expect(409);
      expect(notWaiting.body.message).toBeDefined();
      await answer(MISSING_ID, ['x']).expect(404);

      const runId = await pauseRun(agent.id);
      await answer(runId, ['só uma']).expect(400);
      await answer(runId, ['PostgreSQL', '   ']).expect(400);
      await answer(runId, []).expect(400);
      await answer(runId, ['a', 'b', 'c', 'd', 'e']).expect(400);
      expect((await getRun(runId)).status).toBe('waiting_input');
      expect(runner.run).toHaveBeenCalledTimes(2);
    });

    it('pausa não dispara o trigger Agent e a varredura não encerra quem espera', async () => {
      const target = await createAgent({ name: 'Revisor' });
      const source = await createAgent({
        name: 'Escritor',
        triggers: { agent: { enabled: true, targetAgentId: target.id } },
      });
      const runId = await pauseRun(source.id);
      expect(await countRuns()).toBe(1);

      await db.execute(
        sql`update runs set started_at = now() - interval '2 hours', queued_at = now() - interval '2 hours' where id = ${runId}`,
      );
      expect(await sweeper.sweep()).toEqual([]);
      expect((await getRun(runId)).status).toBe('waiting_input');
    });

    it('agente com Run esperando resposta ainda conta como ativa para o cron', async () => {
      const agent = await createAgent();
      const runId = await pauseRun(agent.id);
      const { body } = await http().get(`/agents/${agent.id}/runs`).expect(200);
      expect(body.items[0]).toMatchObject({
        id: runId,
        status: 'waiting_input',
      });
    });
  });

  describe('aprovação do plano (spec 007)', () => {
    const plan = {
      summary: 'Listar os arquivos e resumir',
      steps: [
        { description: 'Listar arquivos', tools: ['shell'] },
        { description: 'Resumir', tools: [] },
      ],
    };
    const checkpoint = {
      version: 1,
      iteration: 1,
      history: [],
      awaiting: 'approval',
      phase: 'planning',
    };
    const planResult: AgentRunResult = {
      ...okResult,
      text: '',
      finishReason: 'needs_approval',
      pause: { questions: [], plan, checkpoint },
      loop: {
        state: 'waiting_approval',
        objective: 'Listar',
        goalStatus: 'in_progress',
        progress: 'plano proposto',
        transitions: [
          {
            index: 0,
            from: 'idle',
            to: 'perceiving',
            event: 'start',
            iteration: 1,
            reason: 'início',
          },
          {
            index: 1,
            from: 'perceiving',
            to: 'reasoning',
            event: 'perceived',
            iteration: 1,
            reason: 'percebeu',
          },
          {
            index: 2,
            from: 'reasoning',
            to: 'waiting_approval',
            event: 'plan_proposed',
            iteration: 1,
            reason: 'Plano proposto',
          },
        ],
      },
    };
    const decide = (runId: string, body: object) =>
      http().post(`/runs/${runId}/approval`).send(body);
    const approvalAgent = (body: object = {}) =>
      createAgent({ tools: ['shell'], requiresApproval: true, ...body });
    const pauseForApproval = async (agentId: string) => {
      runner.run.mockResolvedValueOnce(planResult);
      const { body } = await startRun(agentId, { input: 'liste' }).expect(202);
      await executor.idle();
      return body.id as string;
    };

    it('CA2: ligar exige aprovação cria nova versão', async () => {
      const agent = await createAgent();
      const { body } = await http()
        .patch(`/agents/${agent.id}`)
        .send({ requiresApproval: true })
        .expect(200);
      expect(body).toMatchObject({ requiresApproval: true, currentVersion: 2 });
      const { body: version } = await http()
        .get(`/agents/${agent.id}/versions/1`)
        .expect(200);
      expect(version.requiresApproval).toBe(false);
    });

    it('CA3: pausa em waiting_approval com o plano e sem passos de tool', async () => {
      const agent = await approvalAgent();
      const runId = await pauseForApproval(agent.id);
      expect(runner.run).toHaveBeenLastCalledWith(
        expect.objectContaining({
          version: expect.objectContaining({ requiresApproval: true }),
        }),
      );

      const run = await getRun(runId);
      expect(run).toMatchObject({
        status: 'waiting_approval',
        output: null,
        finishedAt: null,
        loop: { state: 'waiting_approval' },
        questions: [],
        approvals: [
          {
            round: 1,
            summary: plan.summary,
            steps: plan.steps,
            decision: null,
            feedback: null,
            decidedAt: null,
          },
        ],
      });
      expect(
        run.steps.some((step: { type: string }) => step.type === 'tool_call'),
      ).toBe(false);
    });

    it('CA5: aprovar volta à fila, retoma com a decisão e termina', async () => {
      const agent = await approvalAgent();
      const runId = await pauseForApproval(agent.id);

      const { body } = await decide(runId, { decision: 'approve' }).expect(200);
      expect(body.status).toBe('queued');
      expect(body.approvals[0]).toMatchObject({ decision: 'approve' });
      await executor.idle();

      expect(runner.run).toHaveBeenLastCalledWith(
        expect.objectContaining({
          resume: {
            checkpoint,
            answers: [],
            approval: { decision: 'approve', feedback: null },
          },
        }),
      );
      const run = await getRun(runId);
      expect(run.status).toBe('succeeded');
      expect(run.approvals[0].decidedAt).not.toBeNull();
    });

    it('CA6/CA7: ajustes exigem comentário, voltam a planejar e têm limite', async () => {
      const agent = await approvalAgent();
      const runId = await pauseForApproval(agent.id);
      await decide(runId, { decision: 'revise' }).expect(400);
      await decide(runId, { decision: 'revise', feedback: '   ' }).expect(400);

      // maxPlanRounds = 2 no config dos testes.
      for (const round of [1, 2]) {
        // A retomada continua a numeração: sem repetir as transições.
        runner.run.mockResolvedValueOnce({
          ...planResult,
          loop: { ...planResult.loop!, transitions: [] },
        });
        await decide(runId, {
          decision: 'revise',
          feedback: `ajuste ${round}`,
        }).expect(200);
        await executor.idle();
        expect(runner.run).toHaveBeenLastCalledWith(
          expect.objectContaining({
            resume: expect.objectContaining({
              approval: { decision: 'revise', feedback: `ajuste ${round}` },
            }),
          }),
        );
      }
      const waiting = await getRun(runId);
      expect(waiting.status).toBe('waiting_approval');
      expect(waiting.approvals).toHaveLength(3);

      const refused = await decide(runId, {
        decision: 'revise',
        feedback: 'mais um',
      }).expect(422);
      expect(refused.body.message).toBe(
        'Limite de revisões atingido: aprove ou cancele.',
      );
      expect((await getRun(runId)).status).toBe('waiting_approval');
    });

    it('CA8: cancelar encerra sem executar nem disparar o trigger Agent', async () => {
      const target = await createAgent({ name: 'Revisor' });
      const agent = await approvalAgent({
        name: 'Escritor',
        triggers: { agent: { enabled: true, targetAgentId: target.id } },
      });
      const runId = await pauseForApproval(agent.id);

      const { body } = await decide(runId, {
        decision: 'cancel',
        feedback: 'não precisa mais',
      }).expect(200);
      await executor.idle();
      expect(body).toMatchObject({
        status: 'cancelled',
        error: 'Cancelada na revisão do plano.',
        loop: { state: 'stopped' },
      });
      expect(body.finishedAt).not.toBeNull();
      expect(body.transitions.at(-1)).toMatchObject({
        index: 3,
        from: 'waiting_approval',
        to: 'stopped',
        event: 'cancelled',
      });
      expect(runner.run).toHaveBeenCalledTimes(1);
      expect(await countRuns()).toBe(1);
    });

    it('CA9: decisões ao mesmo tempo: uma vence, a outra recebe 409', async () => {
      const agent = await approvalAgent();
      const runId = await pauseForApproval(agent.id);
      const statuses = (
        await Promise.all([
          decide(runId, { decision: 'approve' }),
          decide(runId, { decision: 'cancel' }),
        ])
      )
        .map((response) => response.status)
        .sort();
      expect(statuses).toEqual([200, 409]);
    });

    it('recusa decisão em Run que não aguarda e corpo inválido', async () => {
      const agent = await createAgent();
      const { body: done } = await startRun(agent.id).expect(202);
      await executor.idle();
      await decide(done.id, { decision: 'approve' }).expect(409);
      await decide(MISSING_ID, { decision: 'approve' }).expect(404);
      await decide(done.id, { decision: 'talvez' }).expect(400);
    });

    it('CA10: aguardando aprovação conta como ativa para o cron e não é varrida', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn');
      const agent = await approvalAgent({
        triggers: {
          cron: { enabled: true, expression: '0 9 * * *', timezone: 'UTC' },
        },
      });
      const runId = await pauseForApproval(agent.id);
      await scheduler.fire(agent.id, new Date('2026-12-07T09:00:10.000Z'));
      expect(await countRuns()).toBe(1);
      expect(JSON.stringify(warn.mock.calls)).toContain('active_run');

      await db.execute(
        sql`update runs set started_at = now() - interval '2 hours', queued_at = now() - interval '2 hours' where id = ${runId}`,
      );
      expect(await sweeper.sweep()).toEqual([]);
      expect((await getRun(runId)).status).toBe('waiting_approval');
    });

    it('CA12: editar o agente durante a pausa não muda a versão da Run', async () => {
      const agent = await approvalAgent();
      const runId = await pauseForApproval(agent.id);
      await http()
        .patch(`/agents/${agent.id}`)
        .send({ requiresApproval: false })
        .expect(200);
      await decide(runId, { decision: 'approve' }).expect(200);
      await executor.idle();
      expect(runner.run).toHaveBeenLastCalledWith(
        expect.objectContaining({
          version: expect.objectContaining({
            number: 1,
            requiresApproval: true,
          }),
        }),
      );
    });

    it('planejamento sem plano termina failed com mensagem clara', async () => {
      const agent = await approvalAgent();
      runner.run.mockResolvedValueOnce({
        ...okResult,
        text: '',
        finishReason: 'no_plan',
      });
      const { body } = await startRun(agent.id).expect(202);
      await executor.idle();
      expect(await getRun(body.id)).toMatchObject({
        status: 'failed',
        error: 'O agente não propôs um plano.',
      });
    });
  });
});
