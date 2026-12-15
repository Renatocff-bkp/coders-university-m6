import type { MemoryConfig } from './memory.types.js';

export const MEMORY_CONFIG = Symbol('MEMORY_CONFIG');

export const DEFAULT_RECENT_LIMIT = 20;
export const DEFAULT_RECENT_CHARS = 4_000;
export const DEFAULT_MAX_ITEMS = 200;

/** Lido no boot: valor inválido derruba a API com mensagem clara. */
export function loadMemoryConfig(
  env: Record<string, string | undefined> = process.env,
): MemoryConfig {
  return {
    recentLimit: positiveInt(
      env,
      'AGENT_MEMORY_RECENT_LIMIT',
      DEFAULT_RECENT_LIMIT,
    ),
    recentChars: positiveInt(
      env,
      'AGENT_MEMORY_RECENT_CHARS',
      DEFAULT_RECENT_CHARS,
    ),
    maxItems: positiveInt(env, 'AGENT_MEMORY_MAX_ITEMS', DEFAULT_MAX_ITEMS),
  };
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
