import { z } from '../../../../../agents/interfaces/http/internal/dto/zod.js';

export const memoryResponseSchema = z
  .object({
    id: z.uuid(),
    content: z.string(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    sourceRun: z
      .object({ id: z.uuid() })
      .nullable()
      .meta({ description: 'Run que gravou a memória (nulo se foi apagada)' }),
    sourceVersionNumber: z.number().int().min(1).nullable().meta({
      description: 'Versão do agente usada pela Run que gravou a memória',
    }),
  })
  .meta({ id: 'AgentMemory' });

export const memoryPageResponseSchema = z
  .object({
    items: z.array(memoryResponseSchema),
    total: z.number().int().min(0),
    limit: z.number().int().min(1),
    offset: z.number().int().min(0),
  })
  .meta({ id: 'AgentMemoryPage' });

export type MemoryResponse = z.infer<typeof memoryResponseSchema>;
export type MemoryPageResponse = z.infer<typeof memoryPageResponseSchema>;
