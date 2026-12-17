import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';

import {
  AGENT_RUNNER,
  AgentRunError,
  maskSecrets,
  type AgentRunProgress,
  type AgentRunResult,
  type AgentRunner,
} from '../../shared/mastra/agent-runner.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { MemoryService } from '../memory/memory.service.js';
import { estimateCostUsd } from '../../shared/mastra/models.js';
import { Clock } from './run.clock.js';
import {
  INTERRUPTED_MESSAGE,
  NO_PLAN_MESSAGE,
  runErrorMessage,
} from './run.rules.js';
import type { RunCompletion, RunExecution, RunOutcome } from './run.types.js';

export type RunCompletionHandler = (completion: RunCompletion) => Promise<void>;
import { RUNS_CONFIG, type RunsConfig } from './runs.config.js';
import { RunsRepository } from './runs.repository.js';

/** Motivo do abort quando a instância está desligando (não é timeout). */
const SHUTDOWN = Symbol('shutdown');

/** Intervalo do pulso das Runs desta instância (ver RunSweeper). */
export const HEARTBEAT_INTERVAL_MS = 10_000;

/**
 * Executa as Runs criadas por esta instância (RF11): fila FIFO em memória com
 * no máximo `RUN_MAX_CONCURRENCY` execuções ao mesmo tempo, timeout por
 * `AbortSignal` e gravação condicional do resultado. Runs de outras instâncias
 * nunca entram aqui; se uma instância cai, a varredura (RF20) as encerra.
 */
@Injectable()
export class RunExecutor
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(RunExecutor.name);
  private readonly queue: string[] = [];
  private readonly inflight = new Map<string, AbortController>();
  private readonly tasks = new Set<Promise<void>>();
  private stopping = false;
  private completionHandler?: RunCompletionHandler;
  private heartbeatTimer?: NodeJS.Timeout;

  constructor(
    private readonly repository: RunsRepository,
    @Inject(AGENT_RUNNER) private readonly runner: AgentRunner,
    @Inject(RUNS_CONFIG) private readonly config: RunsConfig,
    private readonly clock: Clock,
    private readonly memory: MemoryService,
    private readonly knowledge: KnowledgeService,
  ) {}

  /**
   * Chamado depois de gravar o fim de cada Run desta instância (usado pelo
   * trigger `agent`). Roda dentro da task, então `idle()` também o espera.
   */
  onCompleted(handler: RunCompletionHandler): void {
    this.completionHandler = handler;
  }

  enqueue(runId: string): void {
    if (this.stopping) {
      return;
    }
    this.queue.push(runId);
    this.drain();
  }

  /** Execuções em andamento e na fila (para testes e diagnóstico). */
  stats(): { running: number; queued: number } {
    return { running: this.inflight.size, queued: this.queue.length };
  }

  /** Resolve quando a fila e as execuções em andamento terminam. */
  async idle(): Promise<void> {
    while (this.tasks.size > 0 || this.queue.length > 0) {
      await Promise.allSettled(this.tasks);
    }
  }

  onApplicationBootstrap(): void {
    if (!this.config.timersEnabled) {
      return;
    }
    this.heartbeatTimer = setInterval(
      () => void this.heartbeat(),
      HEARTBEAT_INTERVAL_MS,
    );
    this.heartbeatTimer.unref();
  }

  /**
   * Marca as Runs desta instância (na fila ou rodando) como vivas. Se o
   * processo morrer sem desligar, o pulso para e a varredura as encerra.
   */
  async heartbeat(): Promise<void> {
    const runIds = [...this.inflight.keys(), ...this.queue];
    try {
      await this.repository.heartbeat(runIds, this.clock.now());
    } catch (error) {
      this.logger.warn({
        msg: 'run.heartbeat_failed',
        error: maskSecrets(String(error)),
      });
    }
  }

  /**
   * Antes de fechar o pool do banco: aborta o que está rodando e marca como
   * interrompido o que estava rodando ou na fila desta instância.
   */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    clearInterval(this.heartbeatTimer);
    const queued = this.queue.splice(0);
    for (const controller of this.inflight.values()) {
      controller.abort(SHUTDOWN);
    }
    await Promise.allSettled(this.tasks);
    try {
      await this.repository.failQueued(
        queued,
        INTERRUPTED_MESSAGE,
        this.clock.now(),
      );
    } catch (error) {
      this.logger.warn({
        msg: 'run.shutdown_failed',
        error: maskSecrets(String(error)),
      });
    }
  }

  private drain(): void {
    while (
      !this.stopping &&
      this.inflight.size < this.config.maxConcurrency &&
      this.queue.length > 0
    ) {
      const runId = this.queue.shift()!;
      const controller = new AbortController();
      this.inflight.set(runId, controller);
      const task = this.execute(runId, controller)
        .catch((error: unknown) => {
          this.logger.error({
            msg: 'run.executor_error',
            runId,
            error: maskSecrets(String(error)),
          });
        })
        .finally(() => {
          this.inflight.delete(runId);
          this.tasks.delete(task);
          this.drain();
        });
      this.tasks.add(task);
    }
  }

  private async execute(
    runId: string,
    controller: AbortController,
  ): Promise<void> {
    const execution = await this.repository.start(runId, this.clock.now());
    if (!execution) {
      this.logger.warn({ msg: 'run.not_queued', runId });
      return;
    }
    this.logTransition(execution, 'running');

    const timer = setTimeout(
      () => controller.abort(new Error('timeout')),
      this.config.timeoutMs,
    );
    // Estado atual do loop gravado ao vivo, em ordem, sem bloquear a execução.
    let progress: Promise<void> = Promise.resolve();
    const onProgress = (update: AgentRunProgress) => {
      progress = progress
        .then(() =>
          this.repository.updateLoop(runId, {
            state: update.state,
            objective: update.objective,
            goalStatus: update.goalStatus,
            progress: update.progress,
            notes: update.notes,
          }),
        )
        .catch((error: unknown) => {
          this.logger.warn({
            msg: 'run.loop_update_failed',
            runId,
            error: maskSecrets(String(error)),
          });
        });
    };
    let outcome: RunOutcome;
    try {
      const memory = await this.loadMemory(execution);
      const result = await abortable(
        this.runner.run({
          agentId: execution.agentId,
          agentName: execution.agentName,
          version: execution.version,
          input: execution.input,
          signal: controller.signal,
          onProgress,
          memory,
          knowledge: this.knowledgeFor(execution),
          resume: execution.resume ?? undefined,
        }),
        controller.signal,
      );
      outcome = this.success(execution, result);
    } catch (error) {
      outcome = this.failure(execution, error, controller.signal);
    } finally {
      clearTimeout(timer);
    }
    await progress;

    const saved = await this.repository.finish(runId, outcome);
    if (!saved) {
      this.logger.warn({ msg: 'run.finish_skipped', runId });
      return;
    }
    if (outcome.pause) {
      // Pausada esperando o usuário (respostas ou revisão do plano): não
      // terminou, não dispara o trigger Agent.
      this.logTransition(
        execution,
        outcome.pause.plan ? 'waiting_approval' : 'waiting_input',
        outcome,
      );
      return;
    }
    this.logTransition(
      execution,
      outcome.error === null ? 'succeeded' : 'failed',
      outcome,
    );
    if (this.completionHandler && !this.stopping) {
      try {
        await this.completionHandler({
          runId,
          agentId: execution.agentId,
          status: outcome.error === null ? 'succeeded' : 'failed',
          output: outcome.output,
          chainDepth: execution.chainDepth,
        });
      } catch (error) {
        this.logger.error({
          msg: 'run.completion_handler_failed',
          runId,
          error: maskSecrets(String(error)),
        });
      }
    }
  }

  /**
   * Carrega a memória do agente (também na retomada, pois pode ter mudado
   * durante a pausa). Falhar aqui não derruba a Run: segue sem memória (RNF6).
   */
  private async loadMemory(execution: RunExecution) {
    if (
      !execution.memoryEnabled ||
      execution.version.executionMode === 'single_shot'
    ) {
      return undefined;
    }
    try {
      return await this.memory.forAgent(execution.agentId, {
        runId: execution.runId,
        versionId: execution.version.id,
      });
    } catch (error) {
      this.logger.warn({
        msg: 'run.memory_load_failed',
        runId: execution.runId,
        agentId: execution.agentId,
        error: maskSecrets(String(error)),
      });
      return undefined;
    }
  }

  /**
   * Busca na base de conhecimento presa às coleções da versão (spec 005, I3),
   * só quando a versão habilita a tool. O modelo nunca escolhe as coleções.
   */
  private knowledgeFor(execution: RunExecution) {
    if (!execution.version.tools.includes('knowledge_search')) {
      return undefined;
    }
    return this.knowledge.forVersion(execution.version.knowledgeCollectionIds);
  }

  private success(execution: RunExecution, result: AgentRunResult): RunOutcome {
    // Planejamento sem plano (spec 007): nada foi executado, a Run falha.
    if (result.finishReason === 'no_plan') {
      return this.outcome(execution, result, NO_PLAN_MESSAGE);
    }
    return this.outcome(execution, result, null);
  }

  private failure(
    execution: RunExecution,
    error: unknown,
    signal: AbortSignal,
  ): RunOutcome {
    const shutdown = signal.aborted && signal.reason === SHUTDOWN;
    const category = signal.aborted
      ? 'timeout'
      : error instanceof AgentRunError
        ? error.category
        : 'unknown';
    const message = shutdown
      ? INTERRUPTED_MESSAGE
      : runErrorMessage(category, this.config.timeoutMs);
    this.logger.warn({
      msg: 'run.provider_error',
      runId: execution.runId,
      agentId: execution.agentId,
      category: shutdown ? 'shutdown' : category,
      detail: maskSecrets(
        error instanceof AgentRunError ? error.detail : String(error),
      ),
    });
    const partial = error instanceof AgentRunError ? error.partial : undefined;
    return this.outcome(execution, partial ?? {}, message);
  }

  private outcome(
    execution: RunExecution,
    result: Partial<AgentRunResult>,
    error: string | null,
  ): RunOutcome {
    const finishedAt = this.clock.now();
    const inputTokens = result.usage?.inputTokens ?? null;
    const outputTokens = result.usage?.outputTokens ?? null;
    return {
      output: error === null ? (result.text ?? '') : null,
      error,
      finishReason: result.finishReason ?? null,
      inputTokens,
      outputTokens,
      totalTokens:
        result.usage?.totalTokens ??
        (inputTokens !== null && outputTokens !== null
          ? inputTokens + outputTokens
          : null),
      costUsd: estimateCostUsd(
        execution.version.model,
        inputTokens,
        outputTokens,
      ),
      finishedAt,
      durationMs: Math.max(
        0,
        finishedAt.getTime() - execution.startedAt.getTime(),
      ),
      steps: (result.steps ?? []).map((step) => ({
        type: step.type,
        phase: step.phase ?? null,
        iteration: step.iteration ?? null,
        text: step.text,
        inputTokens: step.usage.inputTokens,
        outputTokens: step.usage.outputTokens,
        finishReason: step.finishReason,
      })),
      loop: result.loop
        ? {
            state: result.loop.state,
            objective: result.loop.objective,
            goalStatus: result.loop.goalStatus,
            progress: result.loop.progress,
            notes: result.loop.notes,
          }
        : null,
      transitions: (result.loop?.transitions ?? []).map((transition) => ({
        ...transition,
      })),
      // Só pausa quem terminou sem erro com perguntas.
      pause:
        error === null && result.pause
          ? {
              questions: result.pause.questions.map((question) => ({
                question: question.question,
                options: [...question.options],
              })),
              plan: result.pause.plan
                ? {
                    summary: result.pause.plan.summary,
                    steps: result.pause.plan.steps.map((step) => ({
                      description: step.description,
                      tools: [...step.tools],
                    })),
                  }
                : null,
              checkpoint: result.pause.checkpoint,
            }
          : null,
    };
  }

  /** Log estruturado da transição, sem entrada nem saída (RNF4). */
  private logTransition(
    execution: RunExecution,
    status:
      'running' | 'waiting_input' | 'waiting_approval' | 'succeeded' | 'failed',
    outcome?: RunOutcome,
  ): void {
    this.logger.log({
      msg: 'run.transition',
      runId: execution.runId,
      agentId: execution.agentId,
      trigger: execution.trigger,
      version: execution.version.number,
      status,
      durationMs: outcome?.durationMs,
      inputTokens: outcome?.inputTokens,
      outputTokens: outcome?.outputTokens,
    });
  }
}

/** Rejeita assim que o sinal abortar, mesmo que o runner ignore o sinal. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(new Error('aborted'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error('aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
