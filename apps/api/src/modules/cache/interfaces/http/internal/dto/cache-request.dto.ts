import { CACHE_NAMESPACES } from '../../../../../../shared/cache/cache-namespaces.js';
import { z } from '../../../../../agents/interfaces/http/internal/dto/zod.js';

export const clearCacheQuerySchema = z
  .object({
    namespace: z
      .enum(CACHE_NAMESPACES, {
        error: `Namespace desconhecido. Use um de: ${CACHE_NAMESPACES.join(', ')}.`,
      })
      .optional()
      .meta({ description: 'Namespace a limpar; sem ele, limpa tudo' }),
  })
  .meta({ id: 'ClearCacheQuery' });

export type ClearCacheQueryDto = z.infer<typeof clearCacheQuerySchema>;
