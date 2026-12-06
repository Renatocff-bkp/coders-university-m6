import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, lt, sql } from 'drizzle-orm';

import {
  DATABASE,
  type Database,
} from '../../shared/database/database.module.js';
import {
  agents,
  agentVersions,
  runs,
  runSteps,
  type RunRow,
} from '../../shared/database/schema.js';
import type { PageQuery } from '../agents/agent.types.js';
import { preview } from './run.rules.js';
import {
  ACTIVE_RUN_STATUSES,
  type NewAgentTriggeredRun,
  type NewCronRun,
  type NewRun,
  type Run,
  type RunExecution,
  type RunOutcome,
  type RunPage,
  type RunSummary,
} from './run.types.js';

/**
 * Persistência das Runs. Lê `agents.name` e `agent_versions` só em consultas
 * (join), para não fazer uma query por Run; nunca grava nas tabelas de
 * agentes (desvio documentado no plano, RNF5). Toda transição de status é
 * condicional ao status atual (RNF6).
 */
@Injectable()
export class RunsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(run: NewRun): Promise<RunSummary> {
    const [row] = await this.db
      .insert(runs)
      .values({
        agentId: run.agentId,
        agentVersionId: run.agentVersionId,
        trigger: run.trigger,
        input: run.input,
      })
      .returning();
    return toSummary(row, run.versionNumber);
  }

  /**
   * Insere a Run do disparo de cron. Devolve `null` se outra instância já
   * criou a Run do mesmo `scheduled_for` (RF9). Com `error`, nasce `failed`.
   */
  async createCron(run: NewCronRun, now: Date): Promise<RunSummary | null> {
    const [row] = await this.db
      .insert(runs)
      .values({
        agentId: run.agentId,
        agentVersionId: run.agentVersionId,
        trigger: 'cron',
        input: run.input,
        scheduledFor: run.scheduledFor,
        ...(run.error
          ? { status: 'failed', error: run.error, finishedAt: now }
          : {}),
      })
      .onConflictDoNothing({
        target: [runs.agentId, runs.scheduledFor],
        where: sql`${runs.scheduledFor} is not null`,
      })
      .returning();
    return row ? toSummary(row, run.versionNumber) : null;
  }

  /**
   * Insere a Run disparada pelo fim de outra (trigger `agent`). Com `error`,
   * nasce `failed` (o alvo não pode chamar o modelo).
   */
  async createAgentTriggered(
    run: NewAgentTriggeredRun,
    now: Date,
  ): Promise<RunSummary> {
    const [row] = await this.db
      .insert(runs)
      .values({
        agentId: run.agentId,
        agentVersionId: run.agentVersionId,
        trigger: 'agent',
        input: run.input,
        parentRunId: run.parentRunId,
        chainDepth: run.chainDepth,
        ...(run.error
          ? { status: 'failed', error: run.error, finishedAt: now }
          : {}),
      })
      .returning();
    return toSummary(row, run.versionNumber);
  }

  async hasActiveRun(agentId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: runs.id })
      .from(runs)
      .where(
        and(
          eq(runs.agentId, agentId),
          inArray(runs.status, [...ACTIVE_RUN_STATUSES]),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  /**
   * `queued` → `running`. Devolve a versão gravada na Run, ou `null` se ela não
   * está mais na fila (ex.: a varredura a marcou como `failed`).
   */
  async start(runId: string, now: Date): Promise<RunExecution | null> {
    const [started] = await this.db
      .update(runs)
      .set({ status: 'running', startedAt: now })
      .where(and(eq(runs.id, runId), eq(runs.status, 'queued')))
      .returning({ id: runs.id });
    if (!started) {
      return null;
    }
    const [row] = await this.db
      .select({
        run: runs,
        agentName: agents.name,
        version: agentVersions,
      })
      .from(runs)
      .innerJoin(agents, eq(agents.id, runs.agentId))
      .innerJoin(agentVersions, eq(agentVersions.id, runs.agentVersionId))
      .where(eq(runs.id, runId));
    return {
      runId: row.run.id,
      agentId: row.run.agentId,
      agentName: row.agentName,
      trigger: row.run.trigger,
      input: row.run.input,
      version: {
        id: row.version.id,
        number: row.version.number,
        instructions: row.version.instructions,
        model: row.version.model,
        tools: row.version.tools,
      },
      chainDepth: row.run.chainDepth,
      startedAt: now,
    };
  }

  /**
   * `running` → `succeeded`/`failed`, com os passos, numa transação. Devolve
   * `false` se a Run já não estava `running` (ex.: varrida no meio).
   */
  async finish(runId: string, outcome: RunOutcome): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(runs)
        .set({
          status: outcome.error === null ? 'succeeded' : 'failed',
          output: outcome.output,
          error: outcome.error,
          finishReason: outcome.finishReason,
          inputTokens: outcome.inputTokens,
          outputTokens: outcome.outputTokens,
          totalTokens: outcome.totalTokens,
          costUsd: outcome.costUsd,
          finishedAt: outcome.finishedAt,
          durationMs: outcome.durationMs,
        })
        .where(and(eq(runs.id, runId), eq(runs.status, 'running')))
        .returning({ id: runs.id });
      if (!updated) {
        return false;
      }
      if (outcome.steps.length > 0) {
        await tx.insert(runSteps).values(
          outcome.steps.map((step, index) => ({
            runId,
            index,
            type: step.type,
            phase: step.phase,
            iteration: step.iteration,
            text: step.text,
            inputTokens: step.inputTokens,
            outputTokens: step.outputTokens,
            finishReason: step.finishReason,
          })),
        );
      }
      return true;
    });
  }

  /** Marca Runs ainda na fila como `failed` (ex.: desligamento da instância). */
  async failQueued(
    runIds: readonly string[],
    error: string,
    now: Date,
  ): Promise<number> {
    if (runIds.length === 0) {
      return 0;
    }
    const rows = await this.db
      .update(runs)
      .set({ status: 'failed', error, finishedAt: now })
      .where(and(inArray(runs.id, [...runIds]), eq(runs.status, 'queued')))
      .returning({ id: runs.id });
    return rows.length;
  }

  /**
   * Varredura (RF20): `running` iniciadas antes de `runningBefore` e `queued`
   * criadas antes de `queuedBefore` viram `failed`. Condicional ao status.
   */
  async failOrphans(input: {
    runningBefore: Date;
    queuedBefore: Date;
    error: string;
    now: Date;
  }): Promise<string[]> {
    const durationMs = sql<number>`greatest(0, floor(extract(epoch from (${input.now}::timestamptz - ${runs.startedAt})) * 1000))::int`;
    const running = await this.db
      .update(runs)
      .set({
        status: 'failed',
        error: input.error,
        finishedAt: input.now,
        durationMs,
      })
      .where(
        and(
          eq(runs.status, 'running'),
          lt(runs.startedAt, input.runningBefore),
        ),
      )
      .returning({ id: runs.id });
    const queued = await this.db
      .update(runs)
      .set({ status: 'failed', error: input.error, finishedAt: input.now })
      .where(
        and(eq(runs.status, 'queued'), lt(runs.createdAt, input.queuedBefore)),
      )
      .returning({ id: runs.id });
    return [...running, ...queued].map((row) => row.id);
  }

  /** Runs do agente, da mais nova para a mais antiga (RF16). */
  async list(agentId: string, page: PageQuery): Promise<RunPage> {
    const where = eq(runs.agentId, agentId);
    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select({ run: runs, version: agentVersions.number })
        .from(runs)
        .innerJoin(agentVersions, eq(agentVersions.id, runs.agentVersionId))
        .where(where)
        .orderBy(desc(runs.createdAt), desc(runs.id))
        .limit(page.limit)
        .offset(page.offset),
      this.db.select({ total: count() }).from(runs).where(where),
    ]);
    return {
      items: rows.map(({ run, version }) => toSummary(run, version)),
      total,
      limit: page.limit,
      offset: page.offset,
    };
  }

  async findById(runId: string): Promise<Run | null> {
    const [row] = await this.db
      .select({
        run: runs,
        agentName: agents.name,
        versionNumber: agentVersions.number,
        model: agentVersions.model,
      })
      .from(runs)
      .innerJoin(agents, eq(agents.id, runs.agentId))
      .innerJoin(agentVersions, eq(agentVersions.id, runs.agentVersionId))
      .where(eq(runs.id, runId))
      .limit(1);
    if (!row) {
      return null;
    }
    const steps = await this.db
      .select()
      .from(runSteps)
      .where(eq(runSteps.runId, runId))
      .orderBy(asc(runSteps.index));
    const {
      inputPreview: _input,
      outputPreview: _output,
      ...base
    } = toSummary(row.run, row.versionNumber);
    return {
      ...base,
      input: row.run.input,
      output: row.run.output,
      finishReason: row.run.finishReason,
      totalTokens: row.run.totalTokens,
      model: row.model,
      agent: { id: row.run.agentId, name: row.agentName },
      steps: steps.map((step) => ({
        index: step.index,
        type: step.type,
        phase: step.phase,
        iteration: step.iteration,
        text: step.text,
        inputTokens: step.inputTokens,
        outputTokens: step.outputTokens,
        finishReason: step.finishReason,
      })),
    };
  }
}

function toSummary(run: RunRow, version: number): RunSummary {
  return {
    id: run.id,
    agentId: run.agentId,
    status: run.status,
    trigger: run.trigger,
    version,
    inputPreview: preview(run.input),
    outputPreview: preview(run.output),
    error: run.error,
    inputTokens: run.inputTokens,
    outputTokens: run.outputTokens,
    costUsd: run.costUsd,
    durationMs: run.durationMs,
    scheduledFor: run.scheduledFor,
    parentRunId: run.parentRunId,
    chainDepth: run.chainDepth,
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
  };
}
