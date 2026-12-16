import { and, count, eq, gt, sql } from 'drizzle-orm';

import type { Database } from '../database/database.module.js';
import { cacheEntries } from '../database/schema.js';
import type { CacheLayer, StoredEntry } from './cache-port.js';

/**
 * Camada L2 no Postgres (RF4): `cache_entries` com `expires_at`. Linha vencida
 * lida é apagada (remoção preguiçosa) e conta como miss.
 */
export class PostgresCacheLayer implements CacheLayer {
  readonly name = 'l2' as const;

  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {}

  async get(namespace: string, hash: string): Promise<StoredEntry | null> {
    const [row] = await this.db
      .select({ value: cacheEntries.value, expiresAt: cacheEntries.expiresAt })
      .from(cacheEntries)
      .where(this.match(namespace, hash))
      .limit(1);
    if (!row) {
      return null;
    }
    const remainingMs = row.expiresAt.getTime() - this.now();
    if (remainingMs <= 0) {
      await this.delete(namespace, hash);
      return null;
    }
    return { value: row.value, ttlSeconds: Math.ceil(remainingMs / 1000) };
  }

  async set(
    namespace: string,
    hash: string,
    value: unknown,
    ttlSeconds: number,
  ): Promise<void> {
    const now = this.now();
    const expiresAt = new Date(now + ttlSeconds * 1000);
    const createdAt = new Date(now);
    await this.db
      .insert(cacheEntries)
      .values({ namespace, keyHash: hash, value, expiresAt, createdAt })
      .onConflictDoUpdate({
        target: [cacheEntries.namespace, cacheEntries.keyHash],
        set: { value, expiresAt, createdAt },
      });
  }

  async delete(namespace: string, hash: string): Promise<void> {
    await this.db.delete(cacheEntries).where(this.match(namespace, hash));
  }

  async clear(namespace?: string): Promise<number> {
    const result = await this.db
      .delete(cacheEntries)
      .where(
        namespace === undefined
          ? undefined
          : eq(cacheEntries.namespace, namespace),
      );
    return result.rowCount ?? 0;
  }

  async ping(): Promise<boolean> {
    try {
      await this.db.execute(sql`select 1`);
      return true;
    } catch {
      return false;
    }
  }

  async count(): Promise<Record<string, number>> {
    const rows = await this.db
      .select({ namespace: cacheEntries.namespace, entries: count() })
      .from(cacheEntries)
      .where(gt(cacheEntries.expiresAt, new Date(this.now())))
      .groupBy(cacheEntries.namespace);
    return Object.fromEntries(rows.map((row) => [row.namespace, row.entries]));
  }

  private match(namespace: string, hash: string) {
    return and(
      eq(cacheEntries.namespace, namespace),
      eq(cacheEntries.keyHash, hash),
    );
  }
}
