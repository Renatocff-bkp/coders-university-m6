import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CacheTimeoutError,
  RedisCacheLayer,
  type RedisLike,
} from './redis-cache-layer.js';

/** Redis falso: mapa de chaves com TTL e SCAN por padrão com `*` no fim. */
class FakeRedis implements RedisLike {
  readonly data = new Map<string, { value: string; ex: number }>();
  hang = false;

  get(key: string) {
    return this.op(() => this.data.get(key)?.value ?? null);
  }

  set(key: string, value: string, options: { EX: number }) {
    return this.op(() => this.data.set(key, { value, ex: options.EX }));
  }

  unlink(keys: string[]) {
    return this.op(() => keys.filter((key) => this.data.delete(key)).length);
  }

  async *scanIterator(options: { MATCH: string; COUNT: number }) {
    const prefix = options.MATCH.slice(0, -1);
    const keys = [...this.data.keys()].filter((key) => key.startsWith(prefix));
    for (let i = 0; i < keys.length; i += 2) {
      yield await Promise.resolve(keys.slice(i, i + 2));
    }
  }

  ping() {
    return this.op(() => 'PONG');
  }

  private op<T>(fn: () => T): Promise<T> {
    return this.hang ? new Promise<T>(() => undefined) : Promise.resolve(fn());
  }
}

describe('RedisCacheLayer (L1, spec 006)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('grava com prefixo, namespace e EX e lê o valor em JSON', async () => {
    const redis = new FakeRedis();
    const layer = new RedisCacheLayer(redis, 'cu6:', 200);
    await layer.set('embedding.query', 'abc', [0.5, 1], 86_400);

    expect(redis.data.get('cu6:embedding.query:abc')).toEqual({
      value: '[0.5,1]',
      ex: 86_400,
    });
    expect(await layer.get('embedding.query', 'abc')).toEqual({
      value: [0.5, 1],
      ttlSeconds: null,
    });
    expect(await layer.get('embedding.query', 'nada')).toBeNull();
  });

  it('arredonda o TTL para baixo e nunca grava menos de 1 s', async () => {
    const redis = new FakeRedis();
    const layer = new RedisCacheLayer(redis, 'p:', 200);
    await layer.set('ns', 'a', 1, 0.4);
    await layer.set('ns', 'b', 1, 10.9);
    expect(redis.data.get('p:ns:a')?.ex).toBe(1);
    expect(redis.data.get('p:ns:b')?.ex).toBe(10);
  });

  it('JSON corrompido vira undefined (a validação trata como inválido)', async () => {
    const redis = new FakeRedis();
    redis.data.set('p:ns:a', { value: '{quebrado', ex: 10 });
    const layer = new RedisCacheLayer(redis, 'p:', 200);
    expect(await layer.get('ns', 'a')).toEqual({
      value: undefined,
      ttlSeconds: null,
    });
  });

  it('limpa só o namespace pedido e nunca chaves fora do prefixo', async () => {
    const redis = new FakeRedis();
    for (const key of ['p:a:1', 'p:a:2', 'p:a:3', 'p:b:1', 'outro:a:1']) {
      redis.data.set(key, { value: '1', ex: 10 });
    }
    const layer = new RedisCacheLayer(redis, 'p:', 200);

    expect(await layer.clear('a')).toBe(3);
    expect([...redis.data.keys()]).toEqual(['p:b:1', 'outro:a:1']);
    expect(await layer.clear()).toBe(1);
    expect([...redis.data.keys()]).toEqual(['outro:a:1']);
  });

  it('estoura o timeout quando o Redis não responde', async () => {
    vi.useFakeTimers();
    const redis = new FakeRedis();
    redis.hang = true;
    const layer = new RedisCacheLayer(redis, 'p:', 200);

    const pending = layer.get('ns', 'a');
    const assertion = expect(pending).rejects.toBeInstanceOf(CacheTimeoutError);
    await vi.advanceTimersByTimeAsync(200);
    await assertion;

    const ping = layer.ping();
    await vi.advanceTimersByTimeAsync(200);
    expect(await ping).toBe(false);
  });

  it('ping responde true com o Redis no ar', async () => {
    expect(await new RedisCacheLayer(new FakeRedis(), 'p:', 200).ping()).toBe(
      true,
    );
  });
});
