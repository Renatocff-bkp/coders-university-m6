// Contrato de execução de um agente (spec 002, RF12). A API inteira executa
// por esta interface; a implementação real (`LoopAgentRunner`) executa o loop do
// agente (src/shared/agent-loop) e é a única que fala com a Mastra, e os testes
// injetam uma falsa (RNF2).

import type {
  AgentMemory,
  ApprovalDecision,
  ClarifyingQuestion,
  GoalStatus,
  LoopState,
  LoopTransition,
  ProposedPlan,
} from '../agent-loop/index.js';
import type { KnowledgeSearch } from '../knowledge/knowledge-ports.js';

export const AGENT_RUNNER = Symbol('AGENT_RUNNER');

export interface AgentRunVersion {
  id: string;
  number: number;
  instructions: string;
  model: string;
  /** Ids das tools habilitadas na versão. */
  tools?: readonly string[];
  /** O que conta como terminado; vazio: a entrada da Run é o objetivo. */
  objective?: string | null;
  /** Temperatura do modelo; nula ou ausente: padrão do provedor. */
  temperature?: number | null;
  /**
   * `loop` (padrão): nosso loop, com tools e perguntas. `single_shot`: uma
   * chamada ao modelo com as instruções e a entrada, sem tools.
   */
  executionMode?: 'loop' | 'single_shot';
  /** Coleções da base de conhecimento lidas por `knowledge_search` (spec 005). */
  knowledgeCollectionIds?: readonly string[];
  /**
   * Exige aprovação (spec 007): no loop, propõe um plano e pausa sem executar
   * nenhuma tool até alguém aprovar. Ignorado no `single_shot`.
   */
  requiresApproval?: boolean;
}

export interface AgentRunRequest {
  agentId: string;
  agentName: string;
  version: AgentRunVersion;
  input: string;
  /** Abortado no timeout ou no desligamento da API. */
  signal: AbortSignal;
  /** Avisado a cada transição do loop (estado atual ao vivo). */
  onProgress?: (progress: AgentRunProgress) => void;
  /**
   * Continuação de uma Run pausada: o checkpoint salvo (JSON opaco para quem
   * guarda) e as respostas do usuário, na ordem das perguntas, ou a decisão
   * sobre o plano proposto (spec 007).
   */
  resume?: {
    checkpoint: unknown;
    answers: string[];
    approval?: ApprovalDecision | null;
  };
  /**
   * Memória do agente nesta execução (spec 004): as recentes já carregadas e
   * as operações presas ao agente e à Run. Ausente: memória desligada.
   */
  memory?: AgentMemory;
  /**
   * Busca na base de conhecimento presa às coleções da versão (spec 005),
   * usada pela tool `knowledge_search`. Ausente: a tool responde erro claro.
   */
  knowledge?: KnowledgeSearch;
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
  /** Estado final, objetivo e transições do loop. */
  loop?: AgentRunLoop;
  /**
   * O agente pausou: para perguntar (as perguntas) ou para a revisão do plano
   * (`plan`, perguntas vazias), com o checkpoint para retomar.
   */
  pause?: {
    questions: ClarifyingQuestion[];
    plan?: ProposedPlan;
    checkpoint: unknown;
  };
}

/** Estado atual do loop durante a execução. */
export interface AgentRunProgress {
  /** Notas da execução (memória de curto prazo) neste momento. */
  notes?: Record<string, string>;
  state: LoopState;
  iteration: number;
  objective: string;
  goalStatus: GoalStatus;
  progress: string;
}

export interface AgentRunLoop extends Omit<AgentRunProgress, 'iteration'> {
  transitions: LoopTransition[];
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

export { maskSecrets } from '../security/mask-secrets.js';
