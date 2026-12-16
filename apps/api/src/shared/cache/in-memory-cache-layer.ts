import type { CacheLayer, CacheLayerName, StoredEntry } from './cache-port.js';

/**
 * Camada em memória com a mesma semântica das reais (TTL, prefixo por
 * namespace), para os testes. `failing = true` simula a camada fora do ar.
 */
export class InMemoryCacheLayer implements CacheLayer {
  readonly entries = new Map<string, { value: string; expiresAt: number }>();
  /** Últimos TTLs gravados, por chave interna (para conferir a repopulação). */
  readonly ttls = new Map<string, number>();
  failing = false;

  constructor(
    readonly name: CacheLayerName,
    private readonly now: () => number = Date.now,
    /** A L1 real não sabe o tempo restante; a L2 sabe. */
    private readonly reportsTtl = name === 'l2',
  ) {}

  get(namespace: string, hash: string): Promise<StoredEntry | null> {
    return this.run(() => {
      const key = `${namespace}:${hash}`;
      const entry = this.entries.get(key);
      if (!entry) {
        return null;
      }
      const remainingMs = entry.expiresAt - this.now();
      if (remainingMs <= 0) {
        this.entries.delete(key);
        return null;
      }
      return {
        value: JSON.parse(entry.value) as unknown,
        ttlSeconds: this.reportsTtl ? Math.ceil(remainingMs / 1000) : null,
      };
    });
  }

  set(
    namespace: string,
    hash: string,
    value: unknown,
    ttlSeconds: number,
  ): Promise<void> {
    return this.run(() => {
      const key = `${namespace}:${hash}`;
      this.entries.set(key, {
        value: JSON.stringify(value),
        expiresAt: this.now() + ttlSeconds * 1000,
      });
      this.ttls.set(key, ttlSeconds);
    });
  }

  delete(namespace: string, hash: string): Promise<void> {
    return this.run(() => {
      this.entries.delete(`${namespace}:${hash}`);
    });
  }

  clear(namespace?: string): Promise<number> {
    return this.run(() => {
      let deleted = 0;
      for (const key of this.entries.keys()) {
        if (namespace === undefined || key.startsWith(`${namespace}:`)) {
          this.entries.delete(key);
          deleted++;
        }
      }
      return deleted;
    });
  }

  ping(): Promise<boolean> {
    return Promise.resolve(!this.failing);
  }

  count(): Promise<Record<string, number>> {
    return this.run(() => {
      const counts: Record<string, number> = {};
      for (const [key, entry] of this.entries) {
        if (entry.expiresAt > this.now()) {
          const namespace = key.slice(0, key.lastIndexOf(':'));
          counts[namespace] = (counts[namespace] ?? 0) + 1;
        }
      }
      return counts;
    });
  }

  private run<T>(operation: () => T): Promise<T> {
    if (this.failing) {
      return Promise.reject(new Error(`camada ${this.name} indisponível`));
    }
    return Promise.resolve(operation());
  }
}
