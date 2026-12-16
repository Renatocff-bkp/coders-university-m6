// Redis falso para os e2e do cache (spec 006): mesma interface que a L1 usa do
// cliente real. `down = true` simula o Redis fora do ar (comandos falham).
import type { RedisLike } from '../../src/shared/cache/redis-cache-layer.js';

export class FakeRedis implements RedisLike {
  readonly data = new Map<string, { value: string; ex: number }>();
  down = false;

  get(key: string): Promise<string | null> {
    return this.op(() => this.data.get(key)?.value ?? null);
  }

  set(key: string, value: string, options: { EX: number }): Promise<unknown> {
    return this.op(() => this.data.set(key, { value, ex: options.EX }));
  }

  unlink(keys: string[]): Promise<number> {
    return this.op(() => keys.filter((key) => this.data.delete(key)).length);
  }

  async *scanIterator(options: {
    MATCH: string;
    COUNT: number;
  }): AsyncIterable<string[]> {
    if (this.down) {
      throw new Error('connect ECONNREFUSED 127.0.0.1:6379');
    }
    const prefix = options.MATCH.slice(0, -1);
    yield await Promise.resolve(
      [...this.data.keys()].filter((key) => key.startsWith(prefix)),
    );
  }

  ping(): Promise<unknown> {
    return this.op(() => 'PONG');
  }

  private op<T>(fn: () => T): Promise<T> {
    return this.down
      ? Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:6379'))
      : Promise.resolve(fn());
  }
}
