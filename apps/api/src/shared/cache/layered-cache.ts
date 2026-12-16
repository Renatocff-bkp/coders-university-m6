import { maskSecrets, maskUrlCredentials } from '../security/mask-secrets.js';
import { cacheKeyHash } from './cache-key.js';
import { CACHE_NAMESPACES, type CacheNamespace } from './cache-namespaces.js';
import type {
  Cache,
  CacheHit,
  CacheKeyParts,
  CacheLayer,
  CacheLayerName,
  CacheReadOptions,
  CacheResult,
  CacheStatus,
  ClearResult,
} from './cache-port.js';

/** O que a `LayeredCache` precisa de um logger (o `Logger` do Nest serve). */
export interface CacheLogger {
  debug(message: Record<string, unknown>): void;
  log(message: Record<string, unknown>): void;
  warn(message: Record<string, unknown>): void;
}

export interface LayeredCacheOptions {
  enabled: boolean;
  l1TtlSeconds: number;
  l2TtlSeconds: number;
  /** `null`: sem Redis configurado. */
  l1: CacheLayer | null;
  l2: CacheLayer;
  logger: CacheLogger;
  now?: () => number;
}

/** Intervalo mínimo entre avisos de camada indisponível (RF5). */
export const UNAVAILABLE_WARN_INTERVAL_MS = 60_000;

interface Counters {
  hitsL1: number;
  hitsL2: number;
  misses: number;
}

/**
 * Cache em duas camadas (spec 006): L1 Redis → L2 Postgres → origem. Uma
 * camada que falha é pulada com um aviso (no máximo um por minuto) e nunca
 * derruba quem chamou (RF5). Nenhum log traz chave, valor ou texto (RNF2).
 */
export class LayeredCache implements Cache {
  private readonly now: () => number;
  private readonly counters = new Map<CacheNamespace, Counters>();
  private readonly lastWarn = new Map<CacheLayerName, number>();
  private since: Date;

  constructor(private readonly options: LayeredCacheOptions) {
    this.now = options.now ?? Date.now;
    this.since = new Date(this.now());
  }

  async get<T>(
    namespace: CacheNamespace,
    key: CacheKeyParts,
    options: CacheReadOptions<T> = {},
  ): Promise<CacheHit<T> | null> {
    if (!this.options.enabled) {
      return null;
    }
    const hash = cacheKeyHash(namespace, key);
    const hit = await this.lookup(namespace, hash, options);
    const counters = this.countersOf(namespace);
    if (hit) {
      if (hit.layer === 'l1') counters.hitsL1++;
      else counters.hitsL2++;
      this.options.logger.debug({
        msg: 'cache.hit',
        namespace,
        layer: hit.layer,
      });
    } else {
      counters.misses++;
      this.options.logger.debug({ msg: 'cache.miss', namespace });
    }
    return hit;
  }

  async set<T>(
    namespace: CacheNamespace,
    key: CacheKeyParts,
    value: T,
  ): Promise<void> {
    if (!this.options.enabled) {
      return;
    }
    await this.store(namespace, cacheKeyHash(namespace, key), value);
  }

  async getOrSet<T>(
    namespace: CacheNamespace,
    key: CacheKeyParts,
    produce: () => Promise<T>,
    options: CacheReadOptions<T> = {},
  ): Promise<CacheResult<T>> {
    const hit = await this.get(namespace, key, options);
    if (hit) {
      return { value: hit.value, source: hit.layer };
    }
    // Falha da origem propaga e nada é gravado (RF2).
    const value = await produce();
    await this.set(namespace, key, value);
    return { value, source: 'origin' };
  }

  async delete(namespace: CacheNamespace, key: CacheKeyParts): Promise<void> {
    await this.remove(namespace, cacheKeyHash(namespace, key));
  }

  async clear(namespace?: CacheNamespace): Promise<ClearResult> {
    const { l1, l2, logger } = this.options;
    let l1Deleted: number | null = null;
    if (l1) {
      try {
        l1Deleted = await l1.clear(namespace);
      } catch (error) {
        this.unavailable('l1', error);
      }
    }
    // Sem a L2 não há como limpar: o erro sobe (vira 500 genérico na HTTP).
    const l2Deleted = await l2.clear(namespace);
    if (namespace === undefined) {
      this.counters.clear();
      this.since = new Date(this.now());
    } else {
      this.counters.delete(namespace);
    }
    logger.log({
      msg: 'cache.cleared',
      namespace: namespace ?? 'all',
      l1Deleted,
      l2Deleted,
    });
    return { l1Deleted, l2Deleted };
  }

  async status(): Promise<CacheStatus> {
    const { l1, l2, enabled } = this.options;
    const [l1Reachable, l2Reachable] = await Promise.all([
      l1 ? l1.ping() : Promise.resolve(false),
      l2.ping(),
    ]);
    let counts: Record<string, number> | null = null;
    if (l2Reachable && l2.count) {
      try {
        counts = await l2.count();
      } catch (error) {
        this.unavailable('l2', error);
      }
    }
    return {
      enabled,
      l1: { configured: l1 !== null, reachable: l1Reachable },
      l2: { reachable: l2Reachable },
      namespaces: CACHE_NAMESPACES.map((namespace) => {
        const counters = this.countersOf(namespace);
        return {
          namespace,
          l2Entries: counts === null ? null : (counts[namespace] ?? 0),
          hits: { l1: counters.hitsL1, l2: counters.hitsL2 },
          misses: counters.misses,
        };
      }),
      since: this.since,
    };
  }

  // -------------------------------------------------------------- internos

  private async lookup<T>(
    namespace: CacheNamespace,
    hash: string,
    { validate }: CacheReadOptions<T>,
  ): Promise<CacheHit<T> | null> {
    const { l1, l2, l1TtlSeconds } = this.options;
    if (l1) {
      const entry = await this.safely(l1, () => l1.get(namespace, hash));
      if (entry) {
        if (validate && !validate(entry.value)) {
          await this.invalid(namespace, hash);
          return null;
        }
        return { value: entry.value as T, layer: 'l1' };
      }
    }
    const entry = await this.safely(l2, () => l2.get(namespace, hash));
    if (!entry) {
      return null;
    }
    if (validate && !validate(entry.value)) {
      await this.invalid(namespace, hash);
      return null;
    }
    if (l1) {
      // Repopula a L1 sem passar do que ainda resta na L2 (RF4).
      const ttl = Math.min(l1TtlSeconds, entry.ttlSeconds ?? l1TtlSeconds);
      await this.safely(l1, () => l1.set(namespace, hash, entry.value, ttl));
    }
    return { value: entry.value as T, layer: 'l2' };
  }

  private async store(
    namespace: CacheNamespace,
    hash: string,
    value: unknown,
  ): Promise<void> {
    const { l1, l2, l1TtlSeconds, l2TtlSeconds } = this.options;
    await Promise.all([
      l1
        ? this.safely(l1, () => l1.set(namespace, hash, value, l1TtlSeconds))
        : undefined,
      this.safely(l2, () => l2.set(namespace, hash, value, l2TtlSeconds)),
    ]);
  }

  private async remove(namespace: CacheNamespace, hash: string): Promise<void> {
    const { l1, l2 } = this.options;
    await Promise.all([
      l1 ? this.safely(l1, () => l1.delete(namespace, hash)) : undefined,
      this.safely(l2, () => l2.delete(namespace, hash)),
    ]);
  }

  private async invalid(
    namespace: CacheNamespace,
    hash: string,
  ): Promise<void> {
    this.options.logger.warn({ msg: 'cache.invalid_value', namespace });
    await this.remove(namespace, hash);
  }

  /** Roda a operação na camada; falha vira `null` e um aviso com throttle. */
  private async safely<T>(
    layer: CacheLayer,
    operation: () => Promise<T>,
  ): Promise<T | null> {
    try {
      return await operation();
    } catch (error) {
      this.unavailable(layer.name, error);
      return null;
    }
  }

  private unavailable(layer: CacheLayerName, error: unknown): void {
    const now = this.now();
    const last = this.lastWarn.get(layer);
    if (last !== undefined && now - last < UNAVAILABLE_WARN_INTERVAL_MS) {
      return;
    }
    this.lastWarn.set(layer, now);
    this.options.logger.warn({
      msg: `cache.${layer}_unavailable`,
      error: maskUrlCredentials(
        maskSecrets(error instanceof Error ? error.name : 'Error'),
      ),
      detail: maskUrlCredentials(
        maskSecrets(error instanceof Error ? error.message : String(error)),
      ),
    });
  }

  private countersOf(namespace: CacheNamespace): Counters {
    let counters = this.counters.get(namespace);
    if (!counters) {
      counters = { hitsL1: 0, hitsL2: 0, misses: 0 };
      this.counters.set(namespace, counters);
    }
    return counters;
  }
}
