import { Injectable, Logger } from '@nestjs/common';

import { AgentArchivedError } from '../agents/agent.errors.js';
import type { PageQuery } from '../agents/agent.types.js';
import { AgentsService } from '../agents/agents.service.js';
import { Clock } from './run.clock.js';
import { RunNotFoundError, RunRefusedError } from './run.errors.js';
import { RunExecutor } from './run.executor.js';
import {
  cronInput,
  refusalMessage,
  resolveManualInput,
  truncateToMinute,
} from './run.rules.js';
import type { Run, RunPage, RunSummary } from './run.types.js';
import { RunsRepository } from './runs.repository.js';

export type CronFireResult =
  | { status: 'created'; run: RunSummary }
  | {
      status: 'skipped';
      reason: 'no_schedule' | 'active_run' | 'duplicate';
    };

/** Casos de uso de execuções. Depende de agentes só pelo `AgentsService`. */
@Injectable()
export class RunsService {
  private readonly logger = new Logger(RunsService.name);

  constructor(
    private readonly repository: RunsRepository,
    private readonly agents: AgentsService,
    private readonly executor: RunExecutor,
    private readonly clock: Clock,
  ) {}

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

  async list(agentId: string, page: PageQuery): Promise<RunPage> {
    await this.agents.get(agentId);
    return this.repository.list(agentId, page);
  }

  async get(runId: string): Promise<Run> {
    const run = await this.repository.findById(runId);
    if (!run) {
      throw new RunNotFoundError(runId);
    }
    return run;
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
