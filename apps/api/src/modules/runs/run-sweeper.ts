import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { maskSecrets } from '../../shared/mastra/agent-runner.js';
import { Clock } from './run.clock.js';
import { INTERRUPTED_MESSAGE } from './run.rules.js';
import { RUNS_CONFIG, type RunsConfig } from './runs.config.js';
import { RunsRepository } from './runs.repository.js';

export const SWEEP_INTERVAL_MS = 15_000;
/**
 * Sem pulso há mais que isto, a Run é órfã: a instância que a executava morreu
 * sem desligar (o pulso é a cada HEARTBEAT_INTERVAL_MS = 10 s).
 */
export const HEARTBEAT_STALE_MS = 45_000;
/** Folga além do timeout antes de considerar uma Run `running` órfã. */
export const SWEEP_GRACE_MS = 60_000;

/**
 * Varredura de Runs órfãs (RF20), no boot e a cada 15 s, em todas as
 * instâncias. Encerra o que parou de pulsar ou passou muito do prazo, e a
 * atualização é condicional ao status: uma Run que terminou no meio fica como
 * terminou.
 */
@Injectable()
export class RunSweeper
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RunSweeper.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly repository: RunsRepository,
    @Inject(RUNS_CONFIG) private readonly config: RunsConfig,
    private readonly clock: Clock,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.timersEnabled) {
      return;
    }
    void this.sweep();
    this.timer = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** Devolve os ids encerrados. Falha vira `warn` (I6). */
  async sweep(now: Date = this.clock.now()): Promise<string[]> {
    try {
      const ids = await this.repository.failOrphans({
        staleBefore: new Date(now.getTime() - HEARTBEAT_STALE_MS),
        runningBefore: new Date(
          now.getTime() - this.config.timeoutMs - SWEEP_GRACE_MS,
        ),
        queuedBefore: new Date(now.getTime() - 3 * this.config.timeoutMs),
        error: INTERRUPTED_MESSAGE,
        now,
      });
      if (ids.length > 0) {
        this.logger.warn({ msg: 'run.swept', count: ids.length, runIds: ids });
      }
      return ids;
    } catch (error) {
      this.logger.warn({
        msg: 'run.sweep_failed',
        error: maskSecrets(String(error)),
      });
      return [];
    }
  }
}
