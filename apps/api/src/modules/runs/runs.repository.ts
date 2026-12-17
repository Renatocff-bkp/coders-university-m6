import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';

import {
  DATABASE,
  type Database,
} from '../../shared/database/database.module.js';
import {
  agents,
  agentConfigs,
  agentVersions,
  runs,
  runApprovals,
  runQuestions,
  runSteps,
  runTransitions,
  type RunRow,
} from '../../shared/database/schema.js';
import type { PageQuery } from '../agents/agent.types.js';
import { preview } from './run.rules.js';
import {
  ACTIVE_RUN_STATUSES,
  type ApprovalDecisionKind,
  type NewAgentTriggeredRun,
  type NewCronRun,
  type NewRun,
  type Run,
  type RunExecution,
  type RunLoop,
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
        // Nasce com pulso: se esta instância cair antes de executar, a varredura vê.
        heartbeatAt: sql`now()`,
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
        heartbeatAt: sql`now()`,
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
        heartbeatAt: sql`now()`,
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
      // Na retomada, mantém o início original: a duração cobre a Run inteira.
      .set({
        status: 'running',
        startedAt: sql`coalesce(${runs.startedAt}, ${now}::timestamptz)`,
        heartbeatAt: now,
      })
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
        memoryEnabled: agentConfigs.memoryEnabled,
      })
      .from(runs)
      .innerJoin(agents, eq(agents.id, runs.agentId))
      .innerJoin(agentVersions, eq(agentVersions.id, runs.agentVersionId))
      // Leitura de uma coluna do config do agente (spec 004, I4).
      .innerJoin(agentConfigs, eq(agentConfigs.agentId, runs.agentId))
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
        objective: row.version.objective,
        temperature: row.version.temperature,
        executionMode: row.version.executionMode,
        knowledgeCollectionIds: row.version.knowledgeCollectionIds,
        requiresApproval: row.version.requiresApproval,
      },
      chainDepth: row.run.chainDepth,
      startedAt: row.run.startedAt ?? now,
      memoryEnabled: row.memoryEnabled,
      resume:
        row.run.loopCheckpoint === null
          ? null
          : awaitsApproval(row.run.loopCheckpoint)
            ? {
                checkpoint: row.run.loopCheckpoint,
                answers: [],
                approval: await this.lastApprovalDecision(runId),
              }
            : {
                checkpoint: row.run.loopCheckpoint,
                answers: (await this.lastRound(runId)).map(
                  (question) => question.answer ?? '',
                ),
                approval: null,
              },
    };
  }

  /**
   * Decisão da rodada de revisão mais recente, para retomar o loop (spec
   * 007). Nula se não houver decisão de continuar (aprovar ou ajustar).
   */
  private async lastApprovalDecision(runId: string): Promise<{
    decision: 'approve' | 'revise';
    feedback: string | null;
  } | null> {
    const [last] = await this.db
      .select({
        decision: runApprovals.decision,
        feedback: runApprovals.feedback,
      })
      .from(runApprovals)
      .where(eq(runApprovals.runId, runId))
      .orderBy(desc(runApprovals.round))
      .limit(1);
    if (last?.decision !== 'approve' && last?.decision !== 'revise') {
      return null;
    }
    return { decision: last.decision, feedback: last.feedback };
  }

  /**
   * Decisão sobre o plano pendente (spec 007), numa transação condicional a
   * `waiting_approval`: duas decisões ao mesmo tempo, uma vence (RNF3).
   * Aprovar ou ajustar devolve a Run à fila; cancelar a encerra `cancelled`,
   * com o loop em `stopped` e a transição registrada.
   */
  async decideApproval(
    runId: string,
    input: { decision: ApprovalDecisionKind; feedback: string | null },
    options: { now: Date; maxRevisions: number },
  ): Promise<
    | { status: 'decided'; round: number }
    | { status: 'not_waiting' }
    | { status: 'rounds_exceeded' }
  > {
    const { now } = options;
    return this.db.transaction(async (tx) => {
      const [run] = await tx
        .select({ id: runs.id, checkpoint: runs.loopCheckpoint })
        .from(runs)
        .where(and(eq(runs.id, runId), eq(runs.status, 'waiting_approval')))
        .for('update');
      if (!run) {
        return { status: 'not_waiting' as const };
      }
      const rounds = await tx
        .select()
        .from(runApprovals)
        .where(eq(runApprovals.runId, runId))
        .orderBy(asc(runApprovals.round));
      const pending = rounds.at(-1);
      if (!pending || pending.decision !== null) {
        return { status: 'not_waiting' as const };
      }
      const revisions = rounds.filter(
        (round) => round.decision === 'revise',
      ).length;
      if (input.decision === 'revise' && revisions >= options.maxRevisions) {
        return { status: 'rounds_exceeded' as const };
      }
      await tx
        .update(runApprovals)
        .set({
          decision: input.decision,
          feedback: input.feedback,
          decidedAt: now,
        })
        .where(eq(runApprovals.id, pending.id));

      if (input.decision !== 'cancel') {
        await tx
          .update(runs)
          .set({ status: 'queued', queuedAt: now, heartbeatAt: now })
          .where(eq(runs.id, runId));
        return { status: 'decided' as const, round: pending.round };
      }

      const [{ next }] = await tx
        .select({
          next: sql<number>`coalesce(max(${runTransitions.index}), -1)::int + 1`,
        })
        .from(runTransitions)
        .where(eq(runTransitions.runId, runId));
      await tx
        .update(runs)
        .set({
          status: 'cancelled',
          error: CANCELLED_IN_REVIEW,
          finishedAt: now,
          loopState: 'stopped',
          loopCheckpoint: null,
        })
        .where(eq(runs.id, runId));
      await tx.insert(runTransitions).values({
        runId,
        index: next,
        fromState: 'waiting_approval',
        toState: 'stopped',
        event: 'cancelled',
        iteration: checkpointIteration(run.checkpoint),
        reason: CANCELLED_IN_REVIEW,
      });
      return { status: 'decided' as const, round: pending.round };
    });
  }

  /** Perguntas da rodada mais recente, em ordem. */
  async lastRound(runId: string, db: Database = this.db) {
    return db
      .select()
      .from(runQuestions)
      .where(
        and(
          eq(runQuestions.runId, runId),
          eq(
            runQuestions.round,
            sql`(select max(${runQuestions.round}) from ${runQuestions} where ${runQuestions.runId} = ${runId})`,
          ),
        ),
      )
      .orderBy(asc(runQuestions.index));
  }

  /**
   * Respostas do usuário: `waiting_input` → `queued` e grava cada resposta na
   * rodada pendente. Devolve `false` se a Run já não esperava respostas.
   */
  async answer(runId: string, answers: string[], now: Date): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [queued] = await tx
        .update(runs)
        .set({ status: 'queued', queuedAt: now, heartbeatAt: now })
        .where(and(eq(runs.id, runId), eq(runs.status, 'waiting_input')))
        .returning({ id: runs.id });
      if (!queued) {
        return false;
      }
      const pending = await this.lastRound(runId, tx as unknown as Database);
      for (const question of pending) {
        await tx
          .update(runQuestions)
          .set({ answer: answers[question.index] ?? '', answeredAt: now })
          .where(eq(runQuestions.id, question.id));
      }
      return true;
    });
  }

  /**
   * Estado atual do loop, gravado a cada transição enquanto a Run roda.
   * Condicional a `running`, para não sobrescrever uma Run já encerrada.
   */
  async updateLoop(runId: string, loop: RunLoop): Promise<void> {
    await this.db
      .update(runs)
      .set(loopColumns(loop))
      .where(and(eq(runs.id, runId), eq(runs.status, 'running')));
  }

  /**
   * `running` → `succeeded`/`failed`, ou `waiting_input` quando o agente
   * pausou para perguntar, com os passos, numa transação. Passos e transições
   * de uma retomada continuam a numeração. Devolve `false` se a Run já não
   * estava `running` (ex.: varrida no meio).
   */
  async finish(runId: string, outcome: RunOutcome): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(runs)
        .set({
          status: outcome.pause
            ? outcome.pause.plan
              ? 'waiting_approval'
              : 'waiting_input'
            : outcome.error === null
              ? 'succeeded'
              : 'failed',
          loopCheckpoint: outcome.pause?.checkpoint ?? null,
          output: outcome.pause ? null : outcome.output,
          error: outcome.error,
          finishReason: outcome.finishReason,
          inputTokens: outcome.inputTokens,
          outputTokens: outcome.outputTokens,
          totalTokens: outcome.totalTokens,
          costUsd: outcome.costUsd,
          // Pausada não terminou: sem `finished_at` até a retomada acabar.
          finishedAt: outcome.pause ? null : outcome.finishedAt,
          durationMs: outcome.durationMs,
          // Sem o estado final do loop (ex.: timeout antes de o loop devolver),
          // a falha não pode deixar a Run presa num estado intermediário.
          ...(outcome.loop
            ? loopColumns(outcome.loop)
            : outcome.error !== null
              ? { loopState: failedLoopState }
              : {}),
        })
        .where(and(eq(runs.id, runId), eq(runs.status, 'running')))
        .returning({ id: runs.id });
      if (!updated) {
        return false;
      }
      if (outcome.pause?.plan) {
        const [{ round }] = await tx
          .select({
            round: sql<number>`coalesce(max(${runApprovals.round}), 0)::int + 1`,
          })
          .from(runApprovals)
          .where(eq(runApprovals.runId, runId));
        await tx.insert(runApprovals).values({
          runId,
          round,
          summary: outcome.pause.plan.summary,
          steps: outcome.pause.plan.steps.map((step) => ({
            description: step.description,
            tools: [...step.tools],
          })),
        });
      } else if (outcome.pause && outcome.pause.questions.length > 0) {
        const [{ round }] = await tx
          .select({
            round: sql<number>`coalesce(max(${runQuestions.round}), 0)::int + 1`,
          })
          .from(runQuestions)
          .where(eq(runQuestions.runId, runId));
        await tx.insert(runQuestions).values(
          outcome.pause.questions.map((question, index) => ({
            runId,
            round,
            index,
            question: question.question,
            options: question.options,
          })),
        );
      }
      if (outcome.steps.length > 0) {
        const [{ next }] = await tx
          .select({
            next: sql<number>`coalesce(max(${runSteps.index}), -1)::int + 1`,
          })
          .from(runSteps)
          .where(eq(runSteps.runId, runId));
        await tx.insert(runSteps).values(
          outcome.steps.map((step, offset) => ({
            runId,
            index: next + offset,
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
      if (outcome.transitions.length > 0) {
        await tx.insert(runTransitions).values(
          outcome.transitions.map((transition) => ({
            runId,
            index: transition.index,
            fromState: transition.from,
            toState: transition.to,
            event: transition.event,
            iteration: transition.iteration,
            reason: transition.reason,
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

  /** Pulso das Runs desta instância (na fila ou rodando). */
  async heartbeat(runIds: readonly string[], now: Date): Promise<void> {
    if (runIds.length === 0) {
      return;
    }
    await this.db
      .update(runs)
      .set({ heartbeatAt: now })
      .where(
        and(
          inArray(runs.id, [...runIds]),
          inArray(runs.status, ['queued', 'running']),
        ),
      );
  }

  /**
   * Varredura (RF20): `running` iniciadas antes de `runningBefore` e `queued`
   * na fila desde antes de `queuedBefore` viram `failed`. Condicional ao
   * status. Numa retomada o início original é mantido, então vale o momento
   * em que voltou para a fila (`queued_at`). `waiting_input` nunca é varrida:
   * espera o usuário pelo tempo que for. Com pulso (`heartbeat_at`), basta ele
   * estar parado desde antes de `staleBefore`: a instância que executava morreu
   * sem desligar (ex.: o watch do Nest no Windows mata o processo).
   */
  async failOrphans(input: {
    staleBefore: Date;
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
        loopState: failedLoopState,
      })
      .where(
        and(
          eq(runs.status, 'running'),
          or(
            stale(input.staleBefore),
            lt(
              sql`greatest(${runs.startedAt}, ${runs.queuedAt})`,
              input.runningBefore,
            ),
          ),
        ),
      )
      .returning({ id: runs.id });
    const queued = await this.db
      .update(runs)
      .set({ status: 'failed', error: input.error, finishedAt: input.now })
      .where(
        and(
          eq(runs.status, 'queued'),
          or(stale(input.staleBefore), lt(runs.queuedAt, input.queuedBefore)),
        ),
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
    const transitions = await this.db
      .select()
      .from(runTransitions)
      .where(eq(runTransitions.runId, runId))
      .orderBy(asc(runTransitions.index));
    const questions = await this.db
      .select()
      .from(runQuestions)
      .where(eq(runQuestions.runId, runId))
      .orderBy(asc(runQuestions.round), asc(runQuestions.index));
    const approvals = await this.db
      .select()
      .from(runApprovals)
      .where(eq(runApprovals.runId, runId))
      .orderBy(asc(runApprovals.round));
    const handoffs = await this.db
      .select({ run: runs, agentName: agents.name })
      .from(runs)
      .innerJoin(agents, eq(agents.id, runs.agentId))
      .where(eq(runs.parentRunId, runId))
      .orderBy(asc(runs.createdAt), asc(runs.id));
    const [parent] = row.run.parentRunId
      ? await this.db
          .select({
            id: runs.id,
            agentId: runs.agentId,
            agentName: agents.name,
          })
          .from(runs)
          .innerJoin(agents, eq(agents.id, runs.agentId))
          .where(eq(runs.id, row.run.parentRunId))
          .limit(1)
      : [];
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
      loop: toLoop(row.run),
      transitions: transitions.map((transition) => ({
        index: transition.index,
        from: transition.fromState,
        to: transition.toState,
        event: transition.event,
        iteration: transition.iteration,
        reason: transition.reason,
      })),
      questions: questions.map((question) => ({
        round: question.round,
        index: question.index,
        question: question.question,
        options: question.options,
        answer: question.answer,
        answeredAt: question.answeredAt,
      })),
      approvals: approvals.map((approval) => ({
        round: approval.round,
        summary: approval.summary,
        steps: approval.steps,
        decision: approval.decision,
        feedback: approval.feedback,
        decidedAt: approval.decidedAt,
        createdAt: approval.createdAt,
      })),
      parentRun: parent
        ? {
            id: parent.id,
            agent: { id: parent.agentId, name: parent.agentName },
          }
        : null,
      notes: row.run.notes,
      memoriesSaved: [],
      handoffs: handoffs.map(({ run, agentName }) => ({
        runId: run.id,
        agent: { id: run.agentId, name: agentName },
        status: run.status,
        input: run.input,
        output: run.output,
        error: run.error,
        createdAt: run.createdAt,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
      })),
    };
  }
}

/** Erro gravado na Run cancelada na revisão do plano (spec 007). */
export const CANCELLED_IN_REVIEW = 'Cancelada na revisão do plano.';

/** O checkpoint é opaco; aqui só interessa por que a Run pausou. */
function awaitsApproval(checkpoint: unknown): boolean {
  return (
    typeof checkpoint === 'object' &&
    checkpoint !== null &&
    (checkpoint as { awaiting?: unknown }).awaiting === 'approval'
  );
}

function checkpointIteration(checkpoint: unknown): number {
  const iteration =
    typeof checkpoint === 'object' && checkpoint !== null
      ? (checkpoint as { iteration?: unknown }).iteration
      : undefined;
  return typeof iteration === 'number' ? iteration : 0;
}

/** Encerra o loop em `failed`, sem criar estado em Runs que não usaram o loop. */
const failedLoopState = sql<
  RunLoop['state'] | null
>`case when ${runs.loopState} is null then null else 'failed'::loop_state end`;

function loopColumns(loop: RunLoop) {
  return {
    ...(loop.notes === undefined ? {} : { notes: loop.notes }),
    loopState: loop.state,
    objective: loop.objective,
    goalStatus: loop.goalStatus,
    goalProgress: loop.progress,
  };
}

function toLoop(run: RunRow): RunLoop | null {
  if (run.loopState === null) {
    return null;
  }
  return {
    state: run.loopState,
    objective: run.objective ?? '',
    goalStatus: run.goalStatus ?? 'pending',
    progress: run.goalProgress ?? '',
  };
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

/** Tem pulso e ele parou antes do limite. */
function stale(before: Date) {
  return and(isNotNull(runs.heartbeatAt), lt(runs.heartbeatAt, before));
}
