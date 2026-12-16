import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { maskSecrets } from '../../shared/security/mask-secrets.js';
import { KNOWLEDGE_CONFIG, type KnowledgeConfig } from './knowledge.config.js';
import { KnowledgeRepository } from './knowledge.repository.js';
import { FAILURE_MESSAGES } from './knowledge.rules.js';

export const SWEEP_INTERVAL_MS = 60_000;

/**
 * Varredura de documentos órfãos (RF10, I6): `pending`/`processing` sem pulso
 * há mais de KNOWLEDGE_STALE_AFTER_MS viram `failed`. Roda no boot e a cada
 * 60 s em todas as instâncias; a atualização é condicional ao status.
 */
@Injectable()
export class IngestionSweeper
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(IngestionSweeper.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly repository: KnowledgeRepository,
    @Inject(KNOWLEDGE_CONFIG) private readonly config: KnowledgeConfig,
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

  async sweep(now: Date = new Date()): Promise<string[]> {
    try {
      const ids = await this.repository.failStale(
        new Date(now.getTime() - this.config.staleAfterMs),
        FAILURE_MESSAGES.interrupted,
        now,
      );
      if (ids.length > 0) {
        this.logger.warn({
          msg: 'knowledge.documents_swept',
          count: ids.length,
          documentIds: ids,
        });
      }
      return ids;
    } catch (error) {
      this.logger.warn({
        msg: 'knowledge.sweep_failed',
        error: maskSecrets(String(error)),
      });
      return [];
    }
  }
}
