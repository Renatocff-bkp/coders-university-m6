import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';

import { maskSecrets } from '../../shared/security/mask-secrets.js';
import { IngestionPipeline } from './ingestion.pipeline.js';
import { KNOWLEDGE_CONFIG, type KnowledgeConfig } from './knowledge.config.js';
import { KnowledgeRepository } from './knowledge.repository.js';
import { FAILURE_MESSAGES } from './knowledge.rules.js';
import type { IngestionJob } from './knowledge.types.js';

/** Pulso dos documentos em mãos (I6); a varredura usa KNOWLEDGE_STALE_AFTER_MS. */
export const HEARTBEAT_INTERVAL_MS = 30_000;

/**
 * Fila FIFO em memória da ingestão (RF8, D6), com até
 * KNOWLEDGE_MAX_CONCURRENCY documentos ao mesmo tempo por instância. O
 * conteúdo bruto (buffer do arquivo) só existe aqui, até a extração (D9).
 */
@Injectable()
export class IngestionExecutor
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(IngestionExecutor.name);
  private readonly queue: IngestionJob[] = [];
  private readonly inflight = new Map<string, AbortController>();
  private readonly tasks = new Set<Promise<void>>();
  private heartbeatTimer?: NodeJS.Timeout;
  private stopping = false;

  constructor(
    private readonly pipeline: IngestionPipeline,
    private readonly repository: KnowledgeRepository,
    @Inject(KNOWLEDGE_CONFIG) private readonly config: KnowledgeConfig,
  ) {}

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

  enqueue(job: IngestionJob): void {
    if (this.stopping) {
      return;
    }
    this.queue.push(job);
    this.drain();
  }

  /** Ids que esta instância tem na fila ou processando. */
  heldIds(): string[] {
    return [
      ...this.queue.map((job) => job.documentId),
      ...this.inflight.keys(),
    ];
  }

  async heartbeat(now: Date = new Date()): Promise<void> {
    try {
      await this.repository.touch(this.heldIds(), now);
    } catch (error) {
      this.logger.warn({
        msg: 'knowledge.heartbeat_failed',
        error: maskSecrets(String(error)),
      });
    }
  }

  /** Espera a fila esvaziar (testes). */
  async idle(): Promise<void> {
    while (this.tasks.size > 0 || this.queue.length > 0) {
      await Promise.allSettled(Array.from(this.tasks));
    }
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    clearInterval(this.heartbeatTimer);
    const pending = this.queue.splice(0).map((job) => job.documentId);
    for (const controller of this.inflight.values()) {
      controller.abort();
    }
    await Promise.allSettled(Array.from(this.tasks));
    await Promise.allSettled(
      pending.map((id) =>
        this.repository.markFailed(id, FAILURE_MESSAGES.interrupted),
      ),
    );
  }

  private drain(): void {
    while (
      !this.stopping &&
      this.inflight.size < this.config.maxConcurrency &&
      this.queue.length > 0
    ) {
      const job = this.queue.shift()!;
      const controller = new AbortController();
      this.inflight.set(job.documentId, controller);
      const task = this.pipeline
        .process(job, controller.signal)
        .catch((error: unknown) => {
          this.logger.error({
            msg: 'knowledge.pipeline_crashed',
            documentId: job.documentId,
            error: maskSecrets(String(error)),
          });
        })
        .finally(() => {
          this.inflight.delete(job.documentId);
          this.tasks.delete(task);
          this.drain();
        });
      this.tasks.add(task);
    }
  }
}
