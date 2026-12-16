import type {
  CacheStatus,
  ClearResult,
} from '../../../../../shared/cache/cache-port.js';
import type {
  CacheStatusResponse,
  ClearCacheResponse,
} from './dto/cache-response.dto.js';

/** Nunca expõe chaves, textos nem valores (RF8). */
export function presentCacheStatus(status: CacheStatus): CacheStatusResponse {
  return {
    enabled: status.enabled,
    l1: { ...status.l1 },
    l2: { ...status.l2 },
    namespaces: status.namespaces.map((item) => ({
      namespace: item.namespace,
      l2Entries: item.l2Entries,
      hits: { ...item.hits },
      misses: item.misses,
    })),
    since: status.since.toISOString(),
  };
}

export function presentClearResult(result: ClearResult): ClearCacheResponse {
  return { l1Deleted: result.l1Deleted, l2Deleted: result.l2Deleted };
}
