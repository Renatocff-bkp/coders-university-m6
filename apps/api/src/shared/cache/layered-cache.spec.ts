import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { cacheKeyHash } from './cache-key.js';
import { InMemoryCacheLayer } from './in-memory-cache-layer.js';
import { LayeredCache, UNAVAILABLE_WARN_INTERVAL_MS } from './layered-cache.js';

const NS = 'embedding.query' as const;
const KEY = ['m', 3, 'consulta'] as const;
const HASH = cacheKeyHash(NS, KEY);
const isVector = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length === 3;

describe('LayeredCache (spec 006)', () => {
  let clock: number;
  let l1: InMemoryCacheLayer;
  let l2: InMemoryCacheLayer;
  type LogFn = (message: Record<string, unknown>) => void;
  let logger: {
    debug: Mock<LogFn>;
    log: Mock<LogFn>;
    warn: Mock<LogFn>;
  };
  const now = () => clock;

  function cache(overrides: { enabled?: boolean; withL1?: boolean } = {}) {
    return new LayeredCache({
      enabled: overrides.enabled ?? true,
      l1TtlSeconds: 100,
      l2TtlSeconds: 1_000,
      l1: overrides.withL1 === false ? null : l1,
      l2,
      logger,
      now,
    });
  }

  beforeEach(() => {
    clock = 1_000_000;
    l1 = new InMemoryCacheLayer('l1', now);
    l2 = new InMemoryCacheLayer('l2', now);
    logger = {
      debug: vi.fn<LogFn>(),
      log: vi.fn<LogFn>(),
      warn: vi.fn<LogFn>(),
    };
  });

  it('miss chama a origem uma vez e grava nas duas camadas com o TTL de cada uma', async () => {
    const subject = cache();
    const produce = vi.fn().mockResolvedValue([1, 2, 3]);

    expect(await subject.getOrSet(NS, KEY, produce)).toEqual({
      value: [1, 2, 3],
      source: 'origin',
    });
    expect(await subject.getOrSet(NS, KEY, produce)).toEqual({
      value: [1, 2, 3],
      source: 'l1',
    });
    expect(produce).toHaveBeenCalledTimes(1);
    expect(l1.ttls.get(`${NS}:${HASH}`)).toBe(100);
    expect(l2.ttls.get(`${NS}:${HASH}`)).toBe(1_000);
  });

  it('hit na L2 repopula a L1 com o menor entre o TTL da L1 e o restante (RF4)', async () => {
    await l2.set(NS, HASH, [1, 2, 3], 40);
    const subject = cache();
    const produce = vi.fn();

    expect(await subject.getOrSet(NS, KEY, produce)).toEqual({
      value: [1, 2, 3],
      source: 'l2',
    });
    expect(l1.ttls.get(`${NS}:${HASH}`)).toBe(40);
    expect((await subject.get(NS, KEY))?.layer).toBe('l1');
    expect(produce).not.toHaveBeenCalled();

    await l1.clear();
    await l2.set(NS, HASH, [1, 2, 3], 900);
    await subject.get(NS, KEY);
    expect(l1.ttls.get(`${NS}:${HASH}`)).toBe(100);
  });

  it('entrada vencida na L2 é miss', async () => {
    await l2.set(NS, HASH, [1, 2, 3], 10);
    clock += 10_001;
    const produce = vi.fn().mockResolvedValue([4, 5, 6]);
    expect(
      (await cache({ withL1: false }).getOrSet(NS, KEY, produce)).source,
    ).toBe('origin');
  });

  it('falha da origem propaga e nada é gravado', async () => {
    const subject = cache();
    await expect(
      subject.getOrSet(NS, KEY, () => Promise.reject(new Error('provedor'))),
    ).rejects.toThrow('provedor');
    expect(l1.entries.size).toBe(0);
    expect(l2.entries.size).toBe(0);
  });

  it('valor inválido é miss, sai das duas camadas e é regenerado (RF7)', async () => {
    await l1.set(NS, HASH, [1], 100);
    await l2.set(NS, HASH, [1], 1_000);
    const subject = cache();
    const produce = vi.fn().mockResolvedValue([7, 8, 9]);

    expect(
      await subject.getOrSet(NS, KEY, produce, { validate: isVector }),
    ).toEqual({ value: [7, 8, 9], source: 'origin' });
    expect(logger.warn).toHaveBeenCalledWith({
      msg: 'cache.invalid_value',
      namespace: NS,
    });
    expect((await subject.get(NS, KEY, { validate: isVector }))?.value).toEqual(
      [7, 8, 9],
    );
  });

  it('L1 fora do ar: usa a L2 e avisa no máximo uma vez por minuto (RF5)', async () => {
    l1.failing = true;
    const subject = cache();
    const produce = vi.fn().mockResolvedValue([1, 2, 3]);

    expect((await subject.getOrSet(NS, KEY, produce)).source).toBe('origin');
    expect((await subject.getOrSet(NS, KEY, produce)).source).toBe('l2');
    const warnings = () =>
      logger.warn.mock.calls.filter(
        ([entry]) => (entry as { msg: string }).msg === 'cache.l1_unavailable',
      ).length;
    expect(warnings()).toBe(1);

    clock += UNAVAILABLE_WARN_INTERVAL_MS;
    await subject.get(NS, KEY);
    expect(warnings()).toBe(2);
  });

  it('L2 fora do ar: vai à origem sem erro', async () => {
    l2.failing = true;
    const produce = vi.fn().mockResolvedValue([1, 2, 3]);
    const subject = cache({ withL1: false });
    expect(await subject.getOrSet(NS, KEY, produce)).toEqual({
      value: [1, 2, 3],
      source: 'origin',
    });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ msg: 'cache.l2_unavailable' }),
    );
  });

  it('desligado: sempre chama a origem e não grava (CACHE_ENABLED=false)', async () => {
    const subject = cache({ enabled: false });
    const produce = vi.fn().mockResolvedValue([1, 2, 3]);
    await subject.getOrSet(NS, KEY, produce);
    await subject.getOrSet(NS, KEY, produce);
    expect(produce).toHaveBeenCalledTimes(2);
    expect(l1.entries.size + l2.entries.size).toBe(0);
  });

  it('nenhum log traz a chave, o hash ou o valor (RNF2)', async () => {
    l1.failing = true;
    const subject = cache();
    await subject.getOrSet(NS, KEY, () => Promise.resolve([1, 2, 3]));
    await subject.get(NS, KEY);
    const logged = JSON.stringify([
      ...logger.debug.mock.calls,
      ...logger.warn.mock.calls,
      ...logger.log.mock.calls,
    ]);
    expect(logged).not.toContain('consulta');
    expect(logged).not.toContain(HASH);
  });

  it('status conta entradas na L2, hits por camada e misses da instância', async () => {
    const subject = cache();
    await subject.getOrSet(NS, KEY, () => Promise.resolve([1, 2, 3]));
    await subject.get(NS, KEY);
    await l1.clear();
    await subject.get(NS, KEY);

    expect(await subject.status()).toEqual({
      enabled: true,
      l1: { configured: true, reachable: true },
      l2: { reachable: true },
      namespaces: [
        { namespace: NS, l2Entries: 1, hits: { l1: 1, l2: 1 }, misses: 1 },
      ],
      since: new Date(1_000_000),
    });
  });

  it('status sem Redis e com a L2 fora do ar', async () => {
    l2.failing = true;
    expect(await cache({ withL1: false }).status()).toMatchObject({
      l1: { configured: false, reachable: false },
      l2: { reachable: false },
      namespaces: [{ namespace: NS, l2Entries: null }],
    });
  });

  it('clear apaga das duas camadas, zera os contadores e reinicia o since', async () => {
    const subject = cache();
    await subject.getOrSet(NS, KEY, () => Promise.resolve([1, 2, 3]));
    clock += 5_000;

    expect(await subject.clear(NS)).toEqual({ l1Deleted: 1, l2Deleted: 1 });
    expect((await subject.status()).namespaces[0].misses).toBe(0);
    expect((await subject.status()).since).toEqual(new Date(1_000_000));

    await subject.clear();
    expect((await subject.status()).since).toEqual(new Date(1_005_000));
  });

  it('clear com a L1 fora do ar devolve l1Deleted nulo', async () => {
    l1.failing = true;
    expect(await cache().clear()).toEqual({ l1Deleted: null, l2Deleted: 0 });
  });
});
