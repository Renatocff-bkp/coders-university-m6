// Configuração do cache (spec 006), lida do ambiente e validada no boot:
// valor inválido derruba a API com mensagem clara (RNF7).

export const CACHE_CONFIG = Symbol('CACHE_CONFIG');

export interface CacheConfig {
  enabled: boolean;
  /** `null`: sem L1 (só Postgres). */
  redisUrl: string | null;
  keyPrefix: string;
  l1TtlSeconds: number;
  l2TtlSeconds: number;
  redisTimeoutMs: number;
}

export const CACHE_DEFAULTS = {
  keyPrefix: 'cu6:',
  l1TtlSeconds: 86_400,
  l2TtlSeconds: 2_592_000,
  redisTimeoutMs: 200,
} as const;

export function loadCacheConfig(
  env: Record<string, string | undefined> = process.env,
): CacheConfig {
  const d = CACHE_DEFAULTS;
  const redisUrl = env.REDIS_URL?.trim() || null;
  if (redisUrl !== null && !/^rediss?:\/\/[^/]+/.test(redisUrl)) {
    throw new Error(
      'REDIS_URL deve ser uma URL redis:// ou rediss:// (ou ficar vazia para usar só o Postgres).',
    );
  }
  const keyPrefix = env.CACHE_KEY_PREFIX?.trim() || d.keyPrefix;
  if (/[*?[\]\\\s]/.test(keyPrefix)) {
    throw new Error(
      `CACHE_KEY_PREFIX não pode ter espaços nem os caracteres * ? [ ] \\ (recebido: ${keyPrefix}).`,
    );
  }
  return {
    enabled: bool(env, 'CACHE_ENABLED', true),
    redisUrl,
    keyPrefix,
    l1TtlSeconds: positiveInt(env, 'CACHE_L1_TTL_SECONDS', d.l1TtlSeconds),
    l2TtlSeconds: positiveInt(env, 'CACHE_L2_TTL_SECONDS', d.l2TtlSeconds),
    redisTimeoutMs: positiveInt(
      env,
      'CACHE_REDIS_TIMEOUT_MS',
      d.redisTimeoutMs,
    ),
  };
}

function bool(
  env: Record<string, string | undefined>,
  name: string,
  fallback: boolean,
): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (!raw) {
    return fallback;
  }
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new Error(`${name} deve ser true ou false (recebido: ${raw}).`);
}

function positiveInt(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
): number {
  const raw = env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} deve ser um inteiro positivo (recebido: ${raw}).`);
  }
  return value;
}
