import { CACHE_NAMESPACES } from '../../../../../../shared/cache/cache-namespaces.js';
import { z } from '../../../../../agents/interfaces/http/internal/dto/zod.js';

const counter = z.number().int().min(0);

export const cacheStatusResponseSchema = z
  .object({
    enabled: z.boolean(),
    l1: z
      .object({ configured: z.boolean(), reachable: z.boolean() })
      .meta({ description: 'Camada L1 (Redis)' }),
    l2: z
      .object({ reachable: z.boolean() })
      .meta({ description: 'Camada L2 (Postgres)' }),
    namespaces: z.array(
      z.object({
        namespace: z.enum(CACHE_NAMESPACES),
        l2Entries: counter.nullable().meta({
          description:
            'Entradas não vencidas no Postgres (nulo se a L2 não respondeu)',
        }),
        hits: z.object({ l1: counter, l2: counter }),
        misses: counter,
      }),
    ),
    since: z.iso.datetime().meta({
      description: 'Início da contagem de hits/misses desta instância',
    }),
  })
  .meta({ id: 'CacheStatus' });

export const clearCacheResponseSchema = z
  .object({
    l1Deleted: counter.nullable().meta({
      description: 'Nulo quando o Redis não está configurado ou não respondeu',
    }),
    l2Deleted: counter,
  })
  .meta({ id: 'ClearCacheResult' });

export type CacheStatusResponse = z.infer<typeof cacheStatusResponseSchema>;
export type ClearCacheResponse = z.infer<typeof clearCacheResponseSchema>;
