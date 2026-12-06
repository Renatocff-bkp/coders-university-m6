// Contrato de execução de um agente (spec 002, RF12). A API inteira executa
// por esta interface; a implementação real (`LoopAgentRunner`) executa o loop do
// agente (src/shared/agent-loop) e é a única que fala com a Mastra, e os testes
// injetam uma falsa (RNF2).

export const AGENT_RUNNER = Symbol('AGENT_RUNNER');

export interface AgentRunVersion {
  id: string;
  number: number;
  instructions: string;
  model: string;
  /** Ids das tools habilitadas na versão. */
  tools?: readonly string[];
}

export interface AgentRunRequest {
  agentId: string;
  agentName: string;
  version: AgentRunVersion;
  input: string;
  /** Abortado no timeout ou no desligamento da API. */
  signal: AbortSignal;
}

export interface TokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export interface AgentRunStep {
  type: 'perception' | 'model' | 'tool_call' | 'tool_result' | 'error';
  /** Fase do loop (perceive, reason, act, observe). */
  phase?: 'perceive' | 'reason' | 'act' | 'observe';
  /** Volta do loop, a partir de 1. */
  iteration?: number;
  text: string;
  usage: TokenUsage;
  finishReason: string | null;
}

export interface AgentRunResult {
  text: string;
  finishReason: string | null;
  usage: TokenUsage;
  steps: AgentRunStep[];
}

export interface AgentRunner {
  run(request: AgentRunRequest): Promise<AgentRunResult>;
}

export const AGENT_RUN_ERROR_CATEGORIES = [
  'auth',
  'rate_limit',
  'unavailable',
  'timeout',
  'unknown',
] as const;
export type AgentRunErrorCategory = (typeof AGENT_RUN_ERROR_CATEGORIES)[number];

/**
 * Falha classificada de uma execução. `detail` é técnico e vai só para o log
 * do servidor, já mascarado; a resposta e `runs.error` usam a mensagem segura
 * da categoria (RNF3). `partial` traz o que o provedor chegou a devolver.
 */
export class AgentRunError extends Error {
  override name = 'AgentRunError';

  constructor(
    readonly category: AgentRunErrorCategory,
    readonly detail: string,
    readonly partial?: Partial<AgentRunResult>,
  ) {
    super(`Falha na execução (${category})`);
  }
}

const SECRET_PATTERN = /\b(sk|key)-[A-Za-z0-9_-]{3,}/gi;

/** Mascara sequências no formato de chave (`sk-…`), para logs. */
export function maskSecrets(text: string): string {
  return text.replace(SECRET_PATTERN, (_, prefix: string) => `${prefix}-***`);
}
