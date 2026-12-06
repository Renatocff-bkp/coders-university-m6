// E2E das execuções (spec 002, CA6–CA20). Usam um AgentRunner falso: nenhum
// provedor real é chamado (RNF2). Precisam do Postgres do projeto no ar:
// `bun run infra:up` e `bun run db:migrate`.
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
      expect(oldest.inputPreview).not.toContain('\n');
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
      insert into runs (agent_id, agent_version_id, trigger, status, input, started_at, created_at)
      values
        (${agent.id}, ${versionId}, 'manual', 'running', 'x', now() - interval '10 minutes', now() - interval '10 minutes'),
        (${agent.id}, ${versionId}, 'manual', 'queued', 'x', null, now() - interval '20 minutes'),
        (${agent.id}, ${versionId}, 'manual', 'running', 'x', now() - interval '1 minute', now() - interval '1 minute')
      returning id`);
    const [oldRunning, oldQueued, recent] = orphan.rows.map((r) => r.id);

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
    expect((await getRun(done.id)).status).toBe('succeeded');
    await db.execute(sql`delete from runs where id = ${recent}`);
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
});
