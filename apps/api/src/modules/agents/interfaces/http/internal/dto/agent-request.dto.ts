import { ALLOWED_MODELS } from '../../../../../../shared/mastra/models.js';
import { AGENT_TOOL_IDS } from '../../../../../../shared/mastra/tools/tool-catalog.js';
import {
  AGENT_STATUS_FILTERS,
  EXECUTION_MODES,
  TEMPERATURE_MAX,
  TEMPERATURE_MIN,
} from '../../../../agent.types.js';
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

const agentTriggerSchema = z
  .strictObject({
    enabled: z.boolean().optional(),
    targetAgentId: z.uuid().nullable().optional().meta({
      description: 'Agente ativo disparado ao fim de cada Run com sucesso',
    }),
  })
  .meta({
    description:
      'Trigger Agent: ao terminar com sucesso, dispara outro agente com a saída como entrada',
  });

const triggersSchema = z.strictObject({
  endpoint: endpointTriggerSchema.optional(),
  cron: cronTriggerSchema.optional(),
  agent: agentTriggerSchema.optional(),
});

export const createAgentSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).optional(),
    instructions: z.string().min(1).max(20_000),
    // A regra (lista permitida) é do domínio; o enum aqui só documenta.
    model: z.string().meta({ enum: [...ALLOWED_MODELS] }),
    tools: z
      .array(z.string())
      .max(AGENT_TOOL_IDS.length * 2)
      .optional()
      .meta({
        description:
          'Tools habilitadas (cursor, shell, google_search, knowledge_search)',
        example: ['google_search'],
      }),
    objective: z.string().trim().max(2_000).optional().meta({
      description:
        'Objetivo do loop: o que conta como terminado. Vazio: a entrada da Run é o objetivo',
      example: 'Entregar um resumo com as 3 notícias mais relevantes do dia',
    }),
    temperature: z
      .number()
      .min(TEMPERATURE_MIN)
      .max(TEMPERATURE_MAX)
      // Duas casas, como no banco (numeric(3,2)).
      .transform((value) => Math.round(value * 100) / 100)
      .nullable()
      .optional()
      .meta({
        description:
          'Temperatura do modelo (0 a 2). Nula ou ausente: padrão do provedor',
        example: 0.7,
      }),
    executionMode: z.enum(EXECUTION_MODES).optional().meta({
      description:
        'loop (padrão): Perceber → Raciocinar → Agir → Observar, com tools e perguntas. single_shot: uma chamada ao modelo, sem tools',
    }),
    knowledgeCollectionIds: z.array(z.uuid()).max(40).optional().meta({
      description:
        'Coleções da base de conhecimento lidas pela tool knowledge_search (obrigatórias com ela, 1 a 20). Mudar cria versão',
    }),
    requiresApproval: z.boolean().optional().meta({
      description:
        'Exige aprovação (spec 007): no modo loop o agente propõe um plano e não executa nenhuma tool até alguém aprovar. Padrão false; mudar cria versão',
    }),
    triggers: triggersSchema.optional(),
    memory: z
      .strictObject({ enabled: z.boolean().optional() })
      .optional()
      .meta({
        description:
          'Memória do agente (spec 004). Ligada por padrão; mudar não cria versão',
      }),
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
