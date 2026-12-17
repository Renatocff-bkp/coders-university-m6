import {
  AGENT_STATUSES,
  EXECUTION_MODES,
  RUNNABLE_REASONS,
} from '../../../../agent.types.js';
import { z } from './zod.js';

export const agentResponseSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string(),
    status: z.enum(AGENT_STATUSES),
    instructions: z.string(),
    model: z.string(),
    currentVersion: z.number().int().min(1),
    tools: z.array(z.string()),
    objective: z.string().meta({
      description: "Objetivo do loop ('' = a entrada da Run é o objetivo)",
    }),
    temperature: z
      .number()
      .nullable()
      .meta({ description: 'Temperatura (0 a 2); nula = padrão do provedor' }),
    executionMode: z.enum(EXECUTION_MODES),
    knowledgeCollectionIds: z.array(z.uuid()).meta({
      description: 'Coleções lidas pela tool knowledge_search (spec 005)',
    }),
    requiresApproval: z.boolean().meta({
      description:
        'Exige aprovação do plano antes de executar qualquer tool (spec 007)',
    }),
    runnable: z
      .object({
        manual: z.boolean(),
        reason: z.enum(RUNNABLE_REASONS).nullable(),
      })
      .meta({
        description:
          'Se pode executar manualmente agora e, se não, o motivo (spec 002)',
      }),
    memory: z
      .object({ enabled: z.boolean() })
      .meta({ description: 'Memória de longo prazo e notas da execução' }),
    triggers: z.object({
      endpoint: z.object({ enabled: z.boolean() }),
      cron: z.object({
        enabled: z.boolean(),
        expression: z.string().nullable(),
        timezone: z.string(),
      }),
      agent: z.object({
        enabled: z.boolean(),
        targetAgentId: z.uuid().nullable(),
        target: z
          .object({
            id: z.uuid(),
            name: z.string(),
            status: z.enum(AGENT_STATUSES),
          })
          .nullable(),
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

export const agentVersionSummarySchema = z
  .object({
    number: z.number().int().min(1),
    model: z.string(),
    tools: z.array(z.string()),
    temperature: z.number().nullable(),
    executionMode: z.enum(EXECUTION_MODES),
    knowledgeCollectionIds: z.array(z.uuid()),
    requiresApproval: z.boolean(),
    createdAt: z.iso.datetime(),
    current: z.boolean(),
  })
  .meta({ id: 'AgentVersionSummary' });

export const agentVersionResponseSchema = agentVersionSummarySchema
  .extend({ instructions: z.string(), objective: z.string() })
  .meta({ id: 'AgentVersion' });

export const agentVersionPageResponseSchema = z
  .object({
    items: z.array(agentVersionSummarySchema),
    total: z.number().int(),
    limit: z.number().int(),
    offset: z.number().int(),
  })
  .meta({ id: 'AgentVersionPage' });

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
export type AgentVersionResponse = z.infer<typeof agentVersionResponseSchema>;
export type AgentVersionPageResponse = z.infer<
  typeof agentVersionPageResponseSchema
>;
