import type { CacheLayer, StoredEntry } from './cache-port.js';

/** O que a L1 precisa do cliente Redis (trocado por um falso nos testes). */
export interface RedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options: { EX: number }): Promise<unknown>;
  unlink(keys: string[]): Promise<number>;
  scanIterator(options: {
    MATCH: string;
    COUNT: number;
  }): AsyncIterable<string[]>;
  ping(): Promise<unknown>;
}

/** A operação no Redis passou de `CACHE_REDIS_TIMEOUT_MS`. */
export class CacheTimeoutError extends Error {
  override name = 'CacheTimeoutError';

  constructor(timeoutMs: number) {
    super(`Redis não respondeu em ${timeoutMs} ms`);
  }
}

const SCAN_COUNT = 500;

/** JSON corrompido vira `undefined`: a validação trata como valor inválido. */
function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Camada L1 (RF4/RF5): chaves `${prefix}${namespace}:${hash}`, valor em JSON,
 * TTL por `EX`. Cada operação corre contra o timeout; estourou, lança e a
 * `LayeredCache` trata como indisponível.
 */
export class RedisCacheLayer implements CacheLayer {
  readonly name = 'l1' as const;

  constructor(
    private readonly client: RedisLike,
    private readonly prefix: string,
    private readonly timeoutMs: number,
  ) {}

  async get(namespace: string, hash: string): Promise<StoredEntry | null> {
    const raw = await this.timed(this.client.get(this.key(namespace, hash)));
    if (raw === null) {
      return null;
    }
    return { value: parseJson(raw), ttlSeconds: null };
  }

  async set(
    namespace: string,
    hash: string,
    value: unknown,
    ttlSeconds: number,
  ): Promise<void> {
    await this.timed(
      this.client.set(this.key(namespace, hash), JSON.stringify(value), {
        EX: Math.max(1, Math.floor(ttlSeconds)),
      }),
    );
  }

  async delete(namespace: string, hash: string): Promise<void> {
    await this.timed(this.client.unlink([this.key(namespace, hash)]));
  }

  /** `SCAN` + `UNLINK` só no prefixo; nunca `FLUSHDB` (RF9). */
  async clear(namespace?: string): Promise<number> {
    const match = `${this.prefix}${namespace === undefined ? '' : `${namespace}:`}*`;
    let deleted = 0;
    for await (const keys of this.client.scanIterator({
      MATCH: match,
      COUNT: SCAN_COUNT,
    })) {
      if (keys.length > 0) {
        deleted += await this.timed(this.client.unlink(keys));
      }
    }
    return deleted;
  }

  async ping(): Promise<boolean> {
    try {
      await this.timed(this.client.ping());
      return true;
    } catch {
      return false;
    }
  }

  private key(namespace: string, hash: string): string {
    return `${this.prefix}${namespace}:${hash}`;
  }

  private timed<T>(operation: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new CacheTimeoutError(this.timeoutMs)),
        this.timeoutMs,
      );
    });
    return Promise.race([operation, timeout]).finally(() =>
      clearTimeout(timer),
    );
  }
}
