import { describe, expect, it } from 'vitest';

import { CACHE_DEFAULTS, loadCacheConfig } from './cache.config.js';

describe('configuração do cache (spec 006)', () => {
  it('usa os padrões e fica sem L1 sem REDIS_URL', () => {
    expect(loadCacheConfig({})).toEqual({
      enabled: true,
      redisUrl: null,
      ...CACHE_DEFAULTS,
    });
    expect(loadCacheConfig({ REDIS_URL: '  ' }).redisUrl).toBeNull();
  });

  it('lê os valores do ambiente', () => {
    expect(
      loadCacheConfig({
        CACHE_ENABLED: 'false',
        REDIS_URL: 'redis://user:pw@localhost:6379/0',
        CACHE_KEY_PREFIX: 'app:',
        CACHE_L1_TTL_SECONDS: '60',
        CACHE_L2_TTL_SECONDS: '120',
        CACHE_REDIS_TIMEOUT_MS: '50',
      }),
    ).toEqual({
      enabled: false,
      redisUrl: 'redis://user:pw@localhost:6379/0',
      keyPrefix: 'app:',
      l1TtlSeconds: 60,
      l2TtlSeconds: 120,
      redisTimeoutMs: 50,
    });
  });

  it.each([
    [{ REDIS_URL: 'http://localhost:6379' }, /REDIS_URL/],
    [{ CACHE_ENABLED: 'talvez' }, /CACHE_ENABLED/],
    [{ CACHE_L1_TTL_SECONDS: '0' }, /CACHE_L1_TTL_SECONDS/],
    [{ CACHE_L2_TTL_SECONDS: '-5' }, /CACHE_L2_TTL_SECONDS/],
    [{ CACHE_REDIS_TIMEOUT_MS: '1.5' }, /CACHE_REDIS_TIMEOUT_MS/],
    [{ CACHE_KEY_PREFIX: 'a*b' }, /CACHE_KEY_PREFIX/],
  ])('recusa valor inválido %j', (env, message) => {
    expect(() => loadCacheConfig(env)).toThrow(message);
  });
});
