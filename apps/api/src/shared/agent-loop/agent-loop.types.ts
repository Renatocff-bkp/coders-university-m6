// Contratos do loop de agente (Perceber → Raciocinar → Agir → Observar →
// Iterar). O loop não conhece a Mastra nem o Nest: fala com o modelo pelo
// `Reasoner` e com as tools pelo `ToolBox`, implementados em src/shared/mastra.

export const LOOP_PHASES = ['perceive', 'reason', 'act', 'observe'] as const;
export type LoopPhase = (typeof LOOP_PHASES)[number];

export interface LoopUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

/** Uma tool como o modelo a enxerga: nome, para que serve e a entrada. */
export interface ToolSpec {
  id: string;
  description: string;
  /** JSON Schema da entrada. */
  inputSchema: Record<string, unknown>;
}

export type ToolOutcome =
  | { ok: true; output: unknown }
  | { ok: false; error: string; output?: unknown };

/** Executa as tools habilitadas na versão. Nunca lança: erros viram `ok: false`. */
export interface ToolBox {
  specs(): ToolSpec[];
  execute(
    id: string,
    input: unknown,
    signal: AbortSignal,
  ): Promise<ToolOutcome>;
}

/** Ação escolhida pelo modelo numa iteração. */
export interface LoopAction {
  tool: string;
  input: unknown;
}

/** Resultado de uma ação, já normalizado para voltar ao modelo. */
export interface Observation {
  tool: string;
  ok: boolean;
  /** Texto da saída ou do erro, limitado. */
  content: string;
  durationMs: number;
  /** Mesma ação (tool + entrada) da iteração anterior. */
  repeated: boolean;
}

/** Uma volta completa do loop, como fica no histórico. */
export interface LoopIteration {
  index: number;
  thought: string;
  action: LoopAction | null;
  observation: Observation | null;
}

/** Por que o modelo precisa responder já, sem usar tools. */
export type MustAnswerReason = 'iteration_limit' | 'repeated_action';

/** Tudo o que o modelo recebe para decidir o próximo passo. */
export interface Perception {
  task: string;
  iteration: number;
  maxIterations: number;
  /** Tools disponíveis nesta iteração (vazio quando precisa responder). */
  tools: ToolSpec[];
  history: LoopIteration[];
  mustAnswer: MustAnswerReason | null;
}

export type Decision =
  | { kind: 'final_answer'; thought: string; answer: string }
  | { kind: 'use_tool'; thought: string; tool: string; input: unknown };

export interface Reasoning {
  decision: Decision;
  usage: LoopUsage;
  finishReason: string | null;
}

/** Decide o próximo passo a partir da percepção (uma chamada ao modelo). */
export interface Reasoner {
  reason(perception: Perception, signal: AbortSignal): Promise<Reasoning>;
}

/** Registro de uma fase, para o histórico da Run. */
export interface LoopStep {
  iteration: number;
  phase: LoopPhase;
  /** `false` só em `observe` quando a tool falhou. */
  ok: boolean;
  text: string;
  usage: LoopUsage | null;
  finishReason: string | null;
}

export type LoopStopReason = 'final_answer' | 'max_iterations';

export interface LoopResult {
  answer: string;
  stopReason: LoopStopReason;
  iterations: number;
  usage: LoopUsage;
  steps: LoopStep[];
}

export interface AgentLoopConfig {
  /** Máximo de voltas; a última sempre pede a resposta final. */
  maxIterations: number;
  /** A mesma ação repetida esta quantidade de vezes seguidas força a resposta. */
  maxRepeatedActions: number;
}

/**
 * Falha no meio do loop (ex.: o provedor recusou a chamada). `cause` é o erro
 * original; `partial` traz o que já tinha sido feito.
 */
export class AgentLoopError extends Error {
  override name = 'AgentLoopError';

  constructor(
    override readonly cause: unknown,
    readonly partial: LoopResult,
  ) {
    super('Falha no loop do agente', { cause });
  }
}
