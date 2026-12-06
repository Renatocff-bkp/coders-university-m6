import type { Agent } from '@mastra/core/agent';
import { z } from 'zod';

import {
  renderPerception,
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
  action: z.enum(['use_tool', 'final_answer']),
  tool: z.string().nullable().describe('Id da ferramenta quando use_tool'),
  toolInput: z
    .string()
    .nullable()
    .describe('Entrada da ferramenta em JSON (texto) quando use_tool'),
  answer: z.string().nullable().describe('Resposta final quando final_answer'),
});

export type RawDecision = z.infer<typeof decisionSchema>;

/**
 * Raciocinar: uma chamada ao modelo da versão (via Mastra) com saída
 * estruturada. O `Agent` não tem tools registradas: quem as executa é o loop.
 */
export class MastraReasoner implements Reasoner {
  constructor(private readonly agent: Agent) {}

  async reason(
    perception: Perception,
    signal: AbortSignal,
  ): Promise<Reasoning> {
    const output = await this.agent.generate(renderPerception(perception), {
      abortSignal: signal,
      structuredOutput: { schema: decisionSchema },
    });
    if (output.error) {
      throw output.error;
    }
    const raw = decisionSchema.safeParse(output.object);
    return {
      decision: raw.success
        ? toDecision(raw.data)
        : // Sem objeto válido: trata o texto como resposta final.
          { kind: 'final_answer', thought: '', answer: output.text ?? '' },
      usage: toUsage(output.totalUsage),
      finishReason: output.finishReason ?? null,
    };
  }
}

/** Converte o formato plano do modelo na decisão do loop. */
export function toDecision(raw: RawDecision): Decision {
  if (raw.action === 'use_tool' && raw.tool) {
    return {
      kind: 'use_tool',
      thought: raw.thought,
      tool: raw.tool,
      input: parseToolInput(raw.toolInput),
    };
  }
  return {
    kind: 'final_answer',
    thought: raw.thought,
    answer: raw.answer ?? raw.thought,
  };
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

function toUsage(usage: UsageLike | undefined): LoopUsage {
  return {
    inputTokens: usage?.inputTokens ?? null,
    outputTokens: usage?.outputTokens ?? null,
    totalTokens: usage?.totalTokens ?? null,
  };
}
