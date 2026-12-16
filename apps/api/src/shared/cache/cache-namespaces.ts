// Namespaces conhecidos do cache (spec 006, RF10). Lista fechada: valida o
// `DELETE /cache?namespace=` e define as linhas do `GET /cache/status`.

export const CACHE_NAMESPACES = ['embedding.query'] as const;

export type CacheNamespace = (typeof CACHE_NAMESPACES)[number];

export function isCacheNamespace(value: string): value is CacheNamespace {
  return (CACHE_NAMESPACES as readonly string[]).includes(value);
}
