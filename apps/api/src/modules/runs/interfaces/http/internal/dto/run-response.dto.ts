import { z } from '../../../../../agents/interfaces/http/internal/dto/zod.js';
import {
  LOOP_PHASES,
  RUN_STATUSES,
  RUN_STEP_TYPES,
  RUN_TRIGGERS,
} from '../../../../run.types.js';

const runBaseShape = {
  id: z.uuid(),
  agentId: z.uuid(),
  status: z.enum(RUN_STATUSES),
  trigger: z.enum(RUN_TRIGGERS),
  version: z.number().int().min(1),
  error: z.string().nullable(),
  inputTokens: z.number().int().nullable(),
  outputTokens: z.number().int().nullable(),
  costUsd: z
    .number()
    .nullable()
    .meta({ description: 'Custo estimado em USD, gravado na execução' }),
  durationMs: z.number().int().nullable(),
  scheduledFor: z.iso.datetime().nullable(),
  parentRunId: z
    .uuid()
    .nullable()
    .meta({ description: 'Run que disparou esta (trigger agent)' }),
  chainDepth: z.number().int().min(0),
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
};

export const runSummaryResponseSchema = z
  .object({
    ...runBaseShape,
    inputPreview: z.string(),
    outputPreview: z.string().nullable(),
  })
  .meta({ id: 'RunSummary' });

export const runStepResponseSchema = z
  .object({
    index: z.number().int().min(0),
    type: z.enum(RUN_STEP_TYPES),
    phase: z.enum(LOOP_PHASES).nullable().meta({
      description: 'Fase do loop: perceber, raciocinar, agir, observar',
    }),
    iteration: z.number().int().min(1).nullable(),
    text: z.string(),
    inputTokens: z.number().int().nullable(),
    outputTokens: z.number().int().nullable(),
    finishReason: z.string().nullable(),
  })
  .meta({ id: 'RunStep' });

export const runResponseSchema = z
  .object({
    ...runBaseShape,
    input: z.string(),
    output: z.string().nullable(),
    finishReason: z.string().nullable(),
    totalTokens: z.number().int().nullable(),
    model: z.string(),
    agent: z.object({ id: z.uuid(), name: z.string() }),
    steps: z.array(runStepResponseSchema),
  })
  .meta({ id: 'Run' });

export const runPageResponseSchema = z
  .object({
    items: z.array(runSummaryResponseSchema),
    total: z.number().int(),
    limit: z.number().int(),
    offset: z.number().int(),
  })
  .meta({ id: 'RunPage' });

export type RunSummaryResponse = z.infer<typeof runSummaryResponseSchema>;
export type RunResponse = z.infer<typeof runResponseSchema>;
export type RunPageResponse = z.infer<typeof runPageResponseSchema>;
