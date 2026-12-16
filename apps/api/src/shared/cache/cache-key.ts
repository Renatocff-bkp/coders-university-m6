import { createHash } from 'node:crypto';

import type { CacheKeyParts } from './cache-port.js';

/** Sobe quando o formato da chave ou dos valores mudar (invalida tudo). */
export const CACHE_SCHEMA_VERSION = 1;

/**
 * Chave final (RF3): sha256 do JSON canônico de
 * `[CACHE_SCHEMA_VERSION, namespace, ...partes]`. O texto de origem nunca sai
 * daqui: as camadas só veem o hash (RNF2).
 */
export function cacheKeyHash(namespace: string, parts: CacheKeyParts): string {
  return createHash('sha256')
    .update(canonicalJson([CACHE_SCHEMA_VERSION, namespace, ...parts]))
    .digest('hex');
}

/** `trim` + espaços em branco colapsados; não muda caixa nem acentos. */
export function normalizeCacheText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/** JSON com as chaves de objeto ordenadas (mesmo valor, mesmo texto). */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (
      value === undefined ||
      typeof value === 'function' ||
      typeof value === 'symbol' ||
      typeof value === 'bigint'
    ) {
      throw new TypeError('Parte da chave do cache não é serializável.');
    }
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new TypeError('Parte da chave do cache não é um número finito.');
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`;
}
