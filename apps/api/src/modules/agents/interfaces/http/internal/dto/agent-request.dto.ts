import { ALLOWED_MODELS } from '../../../../../../shared/mastra/models.js';
import { AGENT_STATUS_FILTERS } from '../../../../agent.types.js';
import { z } from './zod.js';

const endpointTriggerSchema = z.strictObject({
  enabled: z.boolean().optional(),
});

const cronTriggerSchema = z.strictObject({
  enabled: z.boolean().optional(),
  expression: z
    .string()
    .trim()
    .optional()
    .meta({ description: 'Cron de 5 campos', example: '0 9 * * 1-5' }),
  timezone: z
    .string()
    .optional()
    .meta({ description: 'Timezone IANA (padrão UTC)', example: 'UTC' }),
});

const triggersSchema = z.strictObject({
  endpoint: endpointTriggerSchema.optional(),
  cron: cronTriggerSchema.optional(),
});

export const createAgentSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).optional(),
    instructions: z.string().min(1).max(20_000),
    // A regra (lista permitida) é do domínio; o enum aqui só documenta.
    model: z.string().meta({ enum: [...ALLOWED_MODELS] }),
    triggers: triggersSchema.optional(),
  })
  .meta({ id: 'CreateAgentRequest' });

export const updateAgentSchema = createAgentSchema
  .partial()
  .meta({ id: 'UpdateAgentRequest' });

export const listAgentsQuerySchema = z.object({
  status: z.enum(AGENT_STATUS_FILTERS).default('active'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const agentIdSchema = z.uuid();

export const versionNumberSchema = z.coerce.number().int().min(1);

export const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type CreateAgentDto = z.infer<typeof createAgentSchema>;
export type UpdateAgentDto = z.infer<typeof updateAgentSchema>;
export type ListAgentsQueryDto = z.infer<typeof listAgentsQuerySchema>;
export type PageQueryDto = z.infer<typeof pageQuerySchema>;
