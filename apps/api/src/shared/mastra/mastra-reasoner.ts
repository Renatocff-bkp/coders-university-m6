import type { Agent } from '@mastra/core/agent';
import { z } from 'zod';

import {
  MAX_OPTIONS_PER_QUESTION,
  MAX_PLAN_STEPS,
  MAX_QUESTIONS_PER_ROUND,
  PLAN_STEP_LIMIT,
  PLAN_SUMMARY_LIMIT,
  renderPerception,
  type ClarifyingQuestion,
  type Decision,
  type LoopUsage,
  type Perception,
  type ProposedPlan,
  type Reasoner,
  type Reasoning,
} from '../agent-loop/index.js';

/**
 * Formato da decisão pedido ao modelo. Plano e com campos anuláveis (em vez
 * de união) para funcionar no modo estrito dos provedores; `toolInput` é JSON
 * em texto porque cada tool tem um schema diferente.
 */
export const decisionSchema = z.object({
  thought: z.string().describe('Raciocínio curto sobre o próximo passo'),
  goalStatus: z
    .enum(['in_progress', 'achieved', 'blocked'])
    .describe('Avaliação do objetivo nesta volta'),
  progress: z
    .string()
    .describe('Resumo do que já foi feito e do que falta para o objetivo'),
  action: z.enum(['use_tool', 'ask_user', 'final_answer', 'propose_plan']),
  tool: z.string().nullable().describe('Id da ferramenta quando use_tool'),
  toolInput: z
    .string()
    .nullable()
    .describe('Entrada da ferramenta em JSON (texto) quando use_tool'),
  questions: z
    .array(
      z.object({
        question: z.string().describe('Pergunta objetiva ao usuário'),
        options: z
          .array(z.string())
          .describe('2 a 4 opções curtas; vazio para resposta livre'),
      }),
    )
    .nullable()
    .describe('Perguntas ao usuário quando ask_user'),
  answer: z.string().nullable().describe('Resposta final quando final_answer'),
  plan: z
    .object({
      summary: z.string().describe('O que vai fazer e por quê'),
      steps: z
        .array(
          z.object({
            description: z.string().describe('O que este passo faz'),
            tools: z
              .array(z.string())
              .describe('Ids das ferramentas que o passo pretende usar'),
          }),
        )
        .describe('Passos do plano, em ordem'),
    })
    .nullable()
    .describe('Plano proposto quando propose_plan (fase de planejamento)'),
});

export type RawDecision = z.infer<typeof decisionSchema>;

/**
 * Raciocinar: uma chamada ao modelo da versão (via Mastra) com saída
 * estruturada. O `Agent` não tem tools registradas: quem as executa é o loop.
 */
export class MastraReasoner implements Reasoner {
  constructor(
    private readonly agent: Agent,
    /** Temperatura da versão; nula: padrão do provedor. */
    private readonly temperature: number | null = null,
  ) {}

  async reason(
    perception: Perception,
    signal: AbortSignal,
  ): Promise<Reasoning> {
    const output = await this.agent.generate(renderPerception(perception), {
      abortSignal: signal,
      structuredOutput: { schema: decisionSchema },
      ...modelSettings(this.temperature),
    });
    if (output.error) {
      throw output.error;
    }
    const raw = decisionSchema.safeParse(output.object);
    return {
      decision: raw.success
        ? toDecision(raw.data)
        : // Sem objeto válido: trata o texto como resposta final.
          {
            kind: 'final_answer',
            thought: '',
            answer: output.text ?? '',
            goal: { status: 'achieved', progress: '' },
          },
      usage: toUsage(output.totalUsage),
      finishReason: output.finishReason ?? null,
    };
  }
}

/** Converte o formato plano do modelo na decisão do loop. */
export function toDecision(raw: RawDecision): Decision {
  const goal = { status: raw.goalStatus, progress: raw.progress };
  if (raw.action === 'use_tool' && raw.tool) {
    return {
      kind: 'use_tool',
      thought: raw.thought,
      tool: raw.tool,
      input: parseToolInput(raw.toolInput),
      goal,
    };
  }
  const plan = normalizePlan(raw.plan);
  if (raw.action === 'propose_plan' && plan) {
    return { kind: 'propose_plan', thought: raw.thought, plan, goal };
  }
  const questions = normalizeQuestions(raw.questions);
  if (raw.action === 'ask_user' && questions.length > 0) {
    return { kind: 'ask_user', thought: raw.thought, questions, goal };
  }
  return {
    kind: 'final_answer',
    thought: raw.thought,
    answer: raw.answer ?? raw.thought,
    goal,
  };
}

/**
 * Limpa as perguntas do modelo: tira vazias e opções repetidas e aplica os
 * limites de uma rodada (estilo feature-concept).
 */
export function normalizeQuestions(
  raw: RawDecision['questions'],
): ClarifyingQuestion[] {
  return (raw ?? [])
    .map((item) => ({
      question: item.question.trim(),
      options: [
        ...new Set(item.options.map((option) => option.trim()).filter(Boolean)),
      ].slice(0, MAX_OPTIONS_PER_QUESTION),
    }))
    .filter((item) => item.question.length > 0)
    .slice(0, MAX_QUESTIONS_PER_ROUND);
}

/**
 * Limpa o plano do modelo (spec 007): textos aparados e cortados, passos
 * vazios fora, no máximo `MAX_PLAN_STEPS`, tools sem repetição. Sem passos,
 * o resumo vira o único passo; sem resumo nem passos, não há plano.
 */
export function normalizePlan(raw: RawDecision['plan']): ProposedPlan | null {
  if (!raw) {
    return null;
  }
  const summary = clipText(raw.summary, PLAN_SUMMARY_LIMIT);
  const steps = raw.steps
    .map((step) => ({
      description: clipText(step.description, PLAN_STEP_LIMIT),
      tools: [
        ...new Set(step.tools.map((tool) => tool.trim()).filter(Boolean)),
      ],
    }))
    .filter((step) => step.description.length > 0)
    .slice(0, MAX_PLAN_STEPS);
  if (steps.length === 0) {
    return summary
      ? {
          summary,
          steps: [
            {
              description: clipText(summary, PLAN_STEP_LIMIT),
              tools: [],
            },
          ],
        }
      : null;
  }
  return { summary: summary || steps[0].description, steps };
}

function clipText(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

/** JSON inválido segue como texto: a validação da tool explica o erro ao modelo. */
function parseToolInput(text: string | null): unknown {
  if (text === null || text.trim() === '') {
    return {};
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

interface UsageLike {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

/** Configuração de chamada do modelo: só manda a temperatura se houver. */
export function modelSettings(temperature: number | null | undefined) {
  return temperature === null || temperature === undefined
    ? {}
    : { modelSettings: { temperature } };
}

export function toUsage(usage: UsageLike | undefined): LoopUsage {
  return {
    inputTokens: usage?.inputTokens ?? null,
    outputTokens: usage?.outputTokens ?? null,
    totalTokens: usage?.totalTokens ?? null,
  };
}
