import { Inject, Injectable, Logger } from '@nestjs/common';

import { AgentNotFoundError } from '../agents/agent.errors.js';
import { AgentArchivedError } from '../agents/agent.errors.js';
import type { PageQuery } from '../agents/agent.types.js';
import { MemoryService } from '../memory/memory.service.js';
import { AgentsService } from '../agents/agents.service.js';
import { Clock } from './run.clock.js';
import {
  RunAnswersInvalidError,
  RunApprovalInvalidError,
  RunNotFoundError,
  RunNotWaitingApprovalError,
  RunNotWaitingError,
  RunPlanRoundsExceededError,
  RunRefusedError,
} from './run.errors.js';
import { RunExecutor } from './run.executor.js';
import {
  agentTriggerInput,
  cronInput,
  refusalMessage,
  resolveManualInput,
  truncateToMinute,
} from './run.rules.js';
import type {
  ApprovalInput,
  Run,
  RunCompletion,
  RunPage,
  RunSummary,
} from './run.types.js';
import { RUNS_CONFIG, type RunsConfig } from './runs.config.js';
import { RunsRepository } from './runs.repository.js';

export type CronFireResult =
  | { status: 'created'; run: RunSummary }
  | {
      status: 'skipped';
      reason: 'no_schedule' | 'active_run' | 'duplicate';
    };

export type AgentTriggerResult =
  | { status: 'created'; run: RunSummary }
  | {
      status: 'skipped';
      reason:
        | 'not_succeeded'
        | 'trigger_disabled'
        | 'max_depth'
        | 'target_unavailable';
    };

/** Casos de uso de execuções. Depende de agentes só pelo `AgentsService`. */
@Injectable()
export class RunsService {
  private readonly logger = new Logger(RunsService.name);

  constructor(
    private readonly repository: RunsRepository,
    private readonly agents: AgentsService,
    private readonly executor: RunExecutor,
    private readonly memory: MemoryService,
    private readonly clock: Clock,
    @Inject(RUNS_CONFIG) private readonly config: RunsConfig,
  ) {
    // Trigger `agent`: ao fim de cada Run desta instância.
    this.executor.onCompleted((completion) =>
      this.fireAgentTrigger(completion).then(() => undefined),
    );
  }

  /** Cria uma Run manual na fila e devolve sem esperar o modelo (RF6/RF7). */
  async createManual(agentId: string, input?: string): Promise<RunSummary> {
    const agent = await this.agents.get(agentId);
    if (agent.runnable.reason === 'archived') {
      throw new AgentArchivedError(agentId);
    }
    if (agent.runnable.reason !== null) {
      throw new RunRefusedError(
        agent.runnable.reason,
        refusalMessage(agent.runnable.reason, agent.model),
      );
    }
    const run = await this.repository.create({
      agentId,
      agentVersionId: agent.currentVersionId,
      versionNumber: agent.currentVersion,
      trigger: 'manual',
      input: resolveManualInput(input),
    });
    this.logger.log({
      msg: 'run.transition',
      runId: run.id,
      agentId,
      trigger: 'manual',
      version: run.version,
      status: 'queued',
    });
    this.executor.enqueue(run.id);
    return run;
  }

  /**
   * Disparo de cron (RF9/RF10). Relê o agente: se foi arquivado ou o cron foi
   * desligado depois que o job foi criado, não faz nada.
   */
  async fireCron(agentId: string, firedAt: Date): Promise<CronFireResult> {
    const scheduledFor = truncateToMinute(firedAt);
    const [schedule] = await this.agents.listCronSchedules(agentId);
    if (!schedule) {
      return this.skip(agentId, scheduledFor, 'no_schedule');
    }
    if (await this.repository.hasActiveRun(agentId)) {
      return this.skip(agentId, scheduledFor, 'active_run');
    }

    const agent = await this.agents.get(agentId);
    const blocker = this.agents.runtimeBlocker(agent);
    const run = await this.repository.createCron(
      {
        agentId,
        agentVersionId: agent.currentVersionId,
        versionNumber: agent.currentVersion,
        trigger: 'cron',
        input: cronInput(scheduledFor, schedule.timezone),
        scheduledFor,
        error: blocker ? refusalMessage(blocker, agent.model) : null,
      },
      this.clock.now(),
    );
    if (!run) {
      return this.skip(agentId, scheduledFor, 'duplicate');
    }
    this.logger.log({
      msg: 'run.transition',
      runId: run.id,
      agentId,
      trigger: 'cron',
      version: run.version,
      status: run.status,
      scheduledFor: scheduledFor.toISOString(),
      ...(blocker ? { reason: blocker } : {}),
    });
    if (run.status === 'queued') {
      this.executor.enqueue(run.id);
    }
    return { status: 'created', run };
  }

  /**
   * Trigger `agent`: quando uma Run termina com sucesso e o agente dela tem o
   * trigger ligado, cria uma Run do agente alvo com a saída como entrada. Lê a
   * configuração atual (não a da versão). O alvo arquivado ou removido é
   * ignorado; sem modelo ou chave, a Run nasce `failed`, como no cron.
   */
  async fireAgentTrigger(
    completion: RunCompletion,
  ): Promise<AgentTriggerResult> {
    if (completion.status !== 'succeeded') {
      return { status: 'skipped', reason: 'not_succeeded' };
    }
    const source = await this.agents.get(completion.agentId);
    const { enabled, targetAgentId } = source.triggers.agent;
    if (source.status !== 'active' || !enabled || targetAgentId === null) {
      return { status: 'skipped', reason: 'trigger_disabled' };
    }
    const chainDepth = completion.chainDepth + 1;
    if (chainDepth > this.config.maxChainDepth) {
      return this.skipChain(completion, targetAgentId, 'max_depth');
    }

    let target;
    try {
      target = await this.agents.get(targetAgentId);
    } catch (error) {
      if (error instanceof AgentNotFoundError) {
        return this.skipChain(completion, targetAgentId, 'target_unavailable');
      }
      throw error;
    }
    if (target.status !== 'active') {
      return this.skipChain(completion, targetAgentId, 'target_unavailable');
    }

    const blocker = this.agents.runtimeBlocker(target);
    const run = await this.repository.createAgentTriggered(
      {
        agentId: target.id,
        agentVersionId: target.currentVersionId,
        versionNumber: target.currentVersion,
        trigger: 'agent',
        input: agentTriggerInput(completion.output),
        parentRunId: completion.runId,
        chainDepth,
        error: blocker ? refusalMessage(blocker, target.model) : null,
      },
      this.clock.now(),
    );
    this.logger.log({
      msg: 'run.transition',
      runId: run.id,
      agentId: target.id,
      trigger: 'agent',
      parentRunId: completion.runId,
      chainDepth,
      version: run.version,
      status: run.status,
      ...(blocker ? { reason: blocker } : {}),
    });
    if (run.status === 'queued') {
      this.executor.enqueue(run.id);
    }
    return { status: 'created', run };
  }

  async list(agentId: string, page: PageQuery): Promise<RunPage> {
    await this.agents.get(agentId);
    return this.repository.list(agentId, page);
  }

  /**
   * Respostas às perguntas do agente, na ordem em que foram feitas. A Run
   * volta para a fila e o loop continua de onde parou.
   */
  async answer(runId: string, answers: string[]): Promise<Run> {
    const run = await this.get(runId);
    if (run.status !== 'waiting_input') {
      throw new RunNotWaitingError(runId);
    }
    const lastRound = Math.max(0, ...run.questions.map((q) => q.round));
    const pending = run.questions.filter(
      (question) => question.round === lastRound,
    );
    const cleaned = answers.map((answer) => answer.trim());
    if (cleaned.length !== pending.length) {
      throw new RunAnswersInvalidError(
        `Responda as ${pending.length} perguntas (recebidas ${cleaned.length}).`,
      );
    }
    const blank = cleaned.findIndex((answer) => answer.length === 0);
    if (blank !== -1) {
      throw new RunAnswersInvalidError(
        `A resposta da pergunta ${blank + 1} está vazia.`,
      );
    }
    const saved = await this.repository.answer(
      runId,
      cleaned,
      this.clock.now(),
    );
    if (!saved) {
      throw new RunNotWaitingError(runId);
    }
    this.logger.log({
      msg: 'run.transition',
      runId,
      agentId: run.agentId,
      status: 'queued',
      reason: 'answered',
      round: lastRound,
    });
    this.executor.enqueue(runId);
    return this.get(runId);
  }

  /**
   * Decisão sobre o plano proposto (spec 007). Aprovar ou pedir ajustes
   * devolve a Run à fila e o loop continua da pausa; cancelar a encerra
   * `cancelled` sem executar nada nem disparar o trigger Agent.
   */
  async decideApproval(runId: string, input: ApprovalInput): Promise<Run> {
    const run = await this.get(runId);
    if (run.status !== 'waiting_approval') {
      throw new RunNotWaitingApprovalError(runId);
    }
    const feedback = input.feedback?.trim() || null;
    if (input.decision === 'revise' && feedback === null) {
      throw new RunApprovalInvalidError(
        'Escreva o que precisa mudar no plano.',
      );
    }
    const outcome = await this.repository.decideApproval(
      runId,
      { decision: input.decision, feedback },
      { now: this.clock.now(), maxRevisions: this.config.maxPlanRounds },
    );
    if (outcome.status === 'not_waiting') {
      throw new RunNotWaitingApprovalError(runId);
    }
    if (outcome.status === 'rounds_exceeded') {
      throw new RunPlanRoundsExceededError(this.config.maxPlanRounds);
    }
    // Sem o plano nem o comentário: podem ter dados sensíveis (RNF2).
    this.logger.log({
      msg: 'run.approval',
      runId,
      agentId: run.agentId,
      round: outcome.round,
      decision: input.decision,
    });
    if (input.decision !== 'cancel') {
      this.executor.enqueue(runId);
    }
    return this.get(runId);
  }

  async get(runId: string): Promise<Run> {
    const run = await this.repository.findById(runId);
    if (!run) {
      throw new RunNotFoundError(runId);
    }
    return { ...run, memoriesSaved: await this.memory.listByRun(runId) };
  }

  private skipChain(
    completion: RunCompletion,
    targetAgentId: string,
    reason: 'max_depth' | 'target_unavailable',
  ): AgentTriggerResult {
    this.logger.warn({
      msg: 'run.agent_trigger_skipped',
      runId: completion.runId,
      agentId: completion.agentId,
      targetAgentId,
      chainDepth: completion.chainDepth,
      reason,
    });
    return { status: 'skipped', reason };
  }

  private skip(
    agentId: string,
    scheduledFor: Date,
    reason: 'no_schedule' | 'active_run' | 'duplicate',
  ): CronFireResult {
    const entry = {
      msg: 'run.cron_skipped',
      agentId,
      scheduledFor: scheduledFor.toISOString(),
      reason,
    };
    if (reason === 'active_run') {
      this.logger.warn(entry);
    } else {
      this.logger.log(entry);
    }
    return { status: 'skipped', reason };
  }
}
