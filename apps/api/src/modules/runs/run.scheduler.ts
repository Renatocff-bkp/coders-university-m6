import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { CronJob } from 'cron';
import type { Subscription } from 'rxjs';

import type { CronSchedule } from '../agents/agent.types.js';
import { AgentsService } from '../agents/agents.service.js';
import { maskSecrets } from '../../shared/mastra/agent-runner.js';
import { Clock } from './run.clock.js';
import { RUNS_CONFIG, type RunsConfig } from './runs.config.js';
import { RunsService } from './runs.service.js';

export const SCHEDULER_SYNC_INTERVAL_MS = 60_000;

interface ScheduledJob {
  schedule: CronSchedule;
  job: CronJob;
}

/**
 * Um `CronJob` por agente ativo com cron ligado (RF8). Cada instância da API
 * tem os seus jobs; o índice único `(agent_id, scheduled_for)` garante uma Run
 * por horário. Reage na hora às mudanças desta instância (`changes$`) e
 * sincroniza com o banco a cada 60 s para enxergar as das outras.
 *
 * Nos testes (I5) os jobs são criados mas não ligados, e não há timer de
 * sync: os testes chamam `sync()` e `fire()` direto.
 */
@Injectable()
export class RunScheduler
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RunScheduler.name);
  private readonly jobs = new Map<string, ScheduledJob>();
  private subscription?: Subscription;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly agents: AgentsService,
    private readonly runs: RunsService,
    @Inject(RUNS_CONFIG) private readonly config: RunsConfig,
    private readonly clock: Clock,
  ) {}

  onApplicationBootstrap(): void {
    this.subscription = this.agents.changes$.subscribe(({ agentId }) => {
      void this.syncAgent(agentId);
    });
    if (this.config.timersEnabled) {
      void this.sync();
      this.timer = setInterval(
        () => void this.sync(),
        SCHEDULER_SYNC_INTERVAL_MS,
      );
      this.timer.unref();
    }
  }

  onApplicationShutdown(): void {
    this.subscription?.unsubscribe();
    clearInterval(this.timer);
    for (const { job } of this.jobs.values()) {
      void job.stop();
    }
    this.jobs.clear();
  }

  /** Agendas com job nesta instância (para testes e diagnóstico). */
  scheduled(): CronSchedule[] {
    return [...this.jobs.values()].map(({ schedule }) => schedule);
  }

  /** Alinha todos os jobs com o banco. Falha vira `warn` (I6). */
  async sync(): Promise<void> {
    let schedules: CronSchedule[];
    try {
      schedules = await this.agents.listCronSchedules();
    } catch (error) {
      this.logger.warn({
        msg: 'run.scheduler_sync_failed',
        error: maskSecrets(String(error)),
      });
      return;
    }
    const wanted = new Map(schedules.map((s) => [s.agentId, s]));
    for (const agentId of this.jobs.keys()) {
      if (!wanted.has(agentId)) {
        this.remove(agentId);
      }
    }
    for (const schedule of wanted.values()) {
      this.upsert(schedule);
    }
  }

  /** Alinha o job de um agente com o banco (após criar, editar ou arquivar). */
  async syncAgent(agentId: string): Promise<void> {
    try {
      const [schedule] = await this.agents.listCronSchedules(agentId);
      if (schedule) {
        this.upsert(schedule);
      } else {
        this.remove(agentId);
      }
    } catch (error) {
      this.logger.warn({
        msg: 'run.scheduler_sync_failed',
        agentId,
        error: maskSecrets(String(error)),
      });
    }
  }

  /** O que o job faz no disparo. Público para os testes, com clock controlado. */
  async fire(agentId: string, firedAt: Date = this.clock.now()): Promise<void> {
    try {
      await this.runs.fireCron(agentId, firedAt);
    } catch (error) {
      this.logger.error({
        msg: 'run.cron_fire_failed',
        agentId,
        error: maskSecrets(String(error)),
      });
    }
  }

  private upsert(schedule: CronSchedule): void {
    const current = this.jobs.get(schedule.agentId);
    if (
      current &&
      current.schedule.expression === schedule.expression &&
      current.schedule.timezone === schedule.timezone
    ) {
      return;
    }
    this.remove(schedule.agentId);
    try {
      const job = CronJob.from({
        cronTime: schedule.expression,
        timeZone: schedule.timezone,
        start: this.config.timersEnabled,
        onTick: () => void this.fire(schedule.agentId),
      });
      this.jobs.set(schedule.agentId, { schedule, job });
      this.logger.log({
        msg: 'run.scheduler_job',
        agentId: schedule.agentId,
        expression: schedule.expression,
        timezone: schedule.timezone,
      });
    } catch (error) {
      this.logger.warn({
        msg: 'run.scheduler_invalid_schedule',
        agentId: schedule.agentId,
        error: maskSecrets(String(error)),
      });
    }
  }

  private remove(agentId: string): void {
    const current = this.jobs.get(agentId);
    if (current) {
      void current.job.stop();
      this.jobs.delete(agentId);
      this.logger.log({ msg: 'run.scheduler_job_removed', agentId });
    }
  }
}
