import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { DATABASE, type Database } from '../database/database.module.js';
import { maskSecrets, maskUrlCredentials } from '../security/mask-secrets.js';
import { CACHE } from './cache-port.js';
import {
  CACHE_CONFIG,
  loadCacheConfig,
  type CacheConfig,
} from './cache.config.js';
import { LayeredCache } from './layered-cache.js';
import { PostgresCacheLayer } from './postgres-cache-layer.js';
import { RedisCacheLayer } from './redis-cache-layer.js';
import { connectRedis, type RedisConnection } from './redis-client.js';

/** Conexão com o Redis da L1; `null` sem `REDIS_URL`. */
export const REDIS_CONNECTION = Symbol('REDIS_CONNECTION');

const logger = new Logger('Cache');

@Injectable()
class CacheLifecycle implements OnApplicationShutdown {
  constructor(
    @Inject(REDIS_CONNECTION) private readonly redis: RedisConnection | null,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await this.redis?.close().catch(() => undefined);
  }
}

/**
 * Cache em duas camadas (spec 006). Global: qualquer módulo injeta `CACHE`.
 * Sem `REDIS_URL` a L1 fica desligada e só a L2 (Postgres) é usada.
 */
@Global()
@Module({
  providers: [
    // Lida no boot: valor inválido derruba a API com mensagem clara (RNF7).
    { provide: CACHE_CONFIG, useFactory: () => loadCacheConfig() },
    {
      provide: REDIS_CONNECTION,
      inject: [CACHE_CONFIG],
      useFactory: (config: CacheConfig): RedisConnection | null =>
        config.enabled && config.redisUrl
          ? connectRedis(config.redisUrl, (error) =>
              // Erros de conexão chegam aqui o tempo todo com o Redis fora do
              // ar; o aviso com throttle fica na LayeredCache.
              logger.debug({
                msg: 'cache.redis_error',
                detail: maskUrlCredentials(
                  maskSecrets(
                    error instanceof Error ? error.message : String(error),
                  ),
                ),
              }),
            )
          : null,
    },
    {
      provide: CACHE,
      inject: [CACHE_CONFIG, REDIS_CONNECTION, DATABASE],
      useFactory: (
        config: CacheConfig,
        redis: RedisConnection | null,
        db: Database,
      ) =>
        new LayeredCache({
          enabled: config.enabled,
          l1TtlSeconds: config.l1TtlSeconds,
          l2TtlSeconds: config.l2TtlSeconds,
          l1: redis
            ? new RedisCacheLayer(
                redis.client,
                config.keyPrefix,
                config.redisTimeoutMs,
              )
            : null,
          l2: new PostgresCacheLayer(db),
          logger,
        }),
    },
    CacheLifecycle,
  ],
  exports: [CACHE, CACHE_CONFIG],
})
export class CacheModule {}
