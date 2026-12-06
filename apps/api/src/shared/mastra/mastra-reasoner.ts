import type { Agent } from '@mastra/core/agent';
import { z } from 'zod';

import {
  MAX_OPTIONS_PER_QUESTION,
  MAX_QUESTIONS_PER_ROUND,
  renderPerception,
  type ClarifyingQuestion,
  type Decision,
  type LoopUsage,
  type Perception,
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
  action: z.enum(['use_tool', 'ask_user', 'final_answer']),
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
