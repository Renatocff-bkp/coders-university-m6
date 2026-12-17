import { z } from '../../../../../agents/interfaces/http/internal/dto/zod.js';
import {
  APPROVAL_DECISIONS,
  GOAL_STATUSES,
  LOOP_PHASES,
  LOOP_STATES,
  LOOP_TRANSITION_EVENTS,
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

export const runLoopResponseSchema = z
  .object({
    state: z.enum(LOOP_STATES).meta({
      description:
        'Estado atual da máquina do loop (ao vivo enquanto a Run roda)',
    }),
    objective: z.string().meta({ description: 'O que conta como terminado' }),
    goalStatus: z.enum(GOAL_STATUSES),
    progress: z.string().meta({
      description:
        'Resumo do que já foi feito e do que falta, segundo o modelo',
    }),
  })
  .meta({ id: 'RunLoop' });

export const runTransitionResponseSchema = z
  .object({
    index: z.number().int().min(0),
    from: z.enum(LOOP_STATES),
    to: z.enum(LOOP_STATES),
    event: z.enum(LOOP_TRANSITION_EVENTS),
    iteration: z.number().int().min(0),
    reason: z.string(),
  })
  .meta({ id: 'RunTransition' });

export const runQuestionResponseSchema = z
  .object({
    round: z.number().int().min(1),
    index: z.number().int().min(0),
    question: z.string(),
    options: z.array(z.string()).meta({
      description: 'Sugestões; o usuário pode responder com outro texto',
    }),
    answer: z.string().nullable(),
    answeredAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'RunQuestion' });

export const runApprovalResponseSchema = z
  .object({
    round: z.number().int().min(1),
    summary: z.string().meta({ description: 'Resumo do plano proposto' }),
    steps: z
      .array(
        z.object({
          description: z.string(),
          tools: z.array(z.string()).meta({
            description: 'Ferramentas que o passo pretende usar',
          }),
        }),
      )
      .meta({ description: 'Passos do plano, em ordem' }),
    decision: z.enum(APPROVAL_DECISIONS).nullable().meta({
      description: 'Nula enquanto aguarda a revisão',
    }),
    feedback: z.string().nullable(),
    decidedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'RunApproval' });

const agentRefSchema = z.object({ id: z.uuid(), name: z.string() });

export const runHandoffResponseSchema = z
  .object({
    runId: z.uuid().meta({ description: 'Execução do agente acionado' }),
    agent: agentRefSchema,
    status: z.enum(RUN_STATUSES),
    input: z.string().meta({ description: 'O que foi enviado ao agente' }),
    output: z
      .string()
      .nullable()
      .meta({ description: 'O que o agente devolveu (nulo até terminar)' }),
    error: z.string().nullable(),
    createdAt: z.iso.datetime(),
    startedAt: z.iso.datetime().nullable(),
    finishedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'RunHandoff' });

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
    loop: runLoopResponseSchema.nullable().meta({
      description: 'Nulo em Runs anteriores ao loop ou que ainda não começaram',
    }),
    transitions: z.array(runTransitionResponseSchema),
    questions: z.array(runQuestionResponseSchema).meta({
      description:
        'Perguntas do agente ao usuário (pendentes quando status = waiting_input)',
    }),
    approvals: z.array(runApprovalResponseSchema).meta({
      description:
        'Rodadas de revisão do plano (spec 007); a última fica pendente quando status = waiting_approval',
    }),
    parentRun: z
      .object({ id: z.uuid(), agent: agentRefSchema })
      .nullable()
      .meta({ description: 'Execução que acionou esta (trigger agent)' }),
    handoffs: z.array(runHandoffResponseSchema).meta({
      description:
        'Agentes acionados por esta execução: entrada enviada e o que devolveram',
    }),
    notes: z.record(z.string(), z.string()).meta({
      description:
        'Notas da execução (memória de curto prazo): só esta Run as usa',
    }),
    memoriesSaved: z
      .array(z.object({ id: z.uuid(), content: z.string() }))
      .meta({
        description:
          'Memórias de longo prazo gravadas por esta execução (as ainda existentes)',
      }),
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
