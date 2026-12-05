import { AGENT_STATUSES } from '../../../../agent.types.js';
import { z } from './zod.js';

export const agentResponseSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string(),
    status: z.enum(AGENT_STATUSES),
    instructions: z.string(),
    model: z.string(),
    triggers: z.object({
      endpoint: z.object({ enabled: z.boolean() }),
      cron: z.object({
        enabled: z.boolean(),
        expression: z.string().nullable(),
        timezone: z.string(),
      }),
    }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    archivedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'Agent' });

export const agentPageResponseSchema = z
  .object({
    items: z.array(agentResponseSchema),
    total: z.number().int(),
    limit: z.number().int(),
    offset: z.number().int(),
  })
  .meta({ id: 'AgentPage' });

export const errorResponseSchema = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.union([z.string(), z.array(z.string())]),
    issues: z
      .array(z.object({ path: z.string(), message: z.string() }))
      .optional(),
  })
  .meta({ id: 'ErrorResponse' });

export type AgentResponse = z.infer<typeof agentResponseSchema>;
export type AgentPageResponse = z.infer<typeof agentPageResponseSchema>;
