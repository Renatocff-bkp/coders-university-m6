// Contratos do loop de agente (Perceber → Raciocinar → Agir → Observar →
// Iterar). O loop não conhece a Mastra nem o Nest: fala com o modelo pelo
// `Reasoner` e com as tools pelo `ToolBox`, implementados em src/shared/mastra.

import type { LoopState, LoopTransition } from './loop-state-machine.js';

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

/**
 * Pergunta de esclarecimento ao usuário. As opções são sugestões curtas; o
 * usuário sempre pode digitar a própria resposta.
 */
export interface ClarifyingQuestion {
  question: string;
  options: string[];
}

/** Pergunta feita ao usuário e a resposta dele (null enquanto não respondeu). */
export interface AnsweredQuestion {
  question: string;
  answer: string | null;
}

/** Uma volta completa do loop, como fica no histórico. */
export interface LoopIteration {
  index: number;
  thought: string;
  action: LoopAction | null;
  observation: Observation | null;
  /** Volta em que o modelo perguntou ao usuário, com as respostas. */
  questions?: AnsweredQuestion[];
}

/** Andamento do objetivo, avaliado pelo modelo a cada volta. */
export const GOAL_STATUSES = [
  'pending',
  'in_progress',
  'achieved',
  'blocked',
] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

/** O objetivo da execução e o quanto falta para alcançá-lo. */
export interface Goal {
  /** O que conta como terminado (da versão do agente ou a própria tarefa). */
  objective: string;
  status: GoalStatus;
  /** Resumo do que já foi feito e do que falta, segundo o modelo. */
  progress: string;
}

/** Estado atual da execução, como o modelo o enxerga a cada volta. */
export interface CurrentState {
  /** Estado da máquina no momento da percepção. */
  state: LoopState;
  goalStatus: GoalStatus;
  progress: string;
  toolCalls: number;
  failedToolCalls: number;
}

/** Avaliação do objetivo devolvida pelo modelo junto com a decisão. */
export interface GoalAssessment {
  status: Exclude<GoalStatus, 'pending'>;
  progress: string;
}

/** Por que o modelo precisa responder já, sem usar tools. */
export type MustAnswerReason = 'iteration_limit' | 'repeated_action';

/** Tudo o que o modelo recebe para decidir o próximo passo. */
export interface Perception {
  task: string;
  objective: string;
  current: CurrentState;
  iteration: number;
  maxIterations: number;
  /** Tools disponíveis nesta iteração (vazio quando precisa responder). */
  tools: ToolSpec[];
  history: LoopIteration[];
  mustAnswer: MustAnswerReason | null;
  /** Se pode pausar para perguntar ao usuário nesta volta. */
  canAsk: boolean;
}

export type Decision = (
  | { kind: 'final_answer'; thought: string; answer: string }
  | { kind: 'use_tool'; thought: string; tool: string; input: unknown }
  | { kind: 'ask_user'; thought: string; questions: ClarifyingQuestion[] }
) & { goal: GoalAssessment };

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

/**
 * Como a execução terminou: objetivo alcançado, objetivo impossível
 * (resposta explica o bloqueio), voltas esgotadas ou pausada esperando o
 * usuário responder perguntas (`needs_input`).
 */
export type LoopStopReason =
  'goal_achieved' | 'goal_blocked' | 'max_iterations' | 'needs_input';

/**
 * Tudo o que o loop precisa para continuar depois das respostas do usuário.
 * Vai para o banco como JSON e volta igual; quem guarda não interpreta.
 */
export interface LoopCheckpoint {
  version: 1;
  /** Última volta feita (a da pergunta). */
  iteration: number;
  history: LoopIteration[];
  goal: Goal;
  usage: LoopUsage;
  repeatedActions: number;
  lastActionKey: string | null;
  toolCalls: number;
  failedToolCalls: number;
  questionRounds: number;
  /** Transições já registradas (as novas continuam a numeração). */
  transitionCount: number;
}

/** Retomada depois da pausa: o checkpoint salvo e as respostas, na ordem. */
export interface LoopResume {
  checkpoint: LoopCheckpoint;
  answers: string[];
}

export interface LoopResult {
  answer: string;
  stopReason: LoopStopReason;
  iterations: number;
  /** Acumulado desde o início, inclusive antes de pausas. */
  usage: LoopUsage;
  /** Só os passos desta execução (depois de uma retomada, os novos). */
  steps: LoopStep[];
  /** Estado em que a máquina terminou (final, exceto em falha inesperada). */
  finalState: LoopState;
  goal: Goal;
  /** Só as transições desta execução, com a numeração continuada. */
  transitions: LoopTransition[];
  /** Com `needs_input`: as perguntas e o checkpoint para retomar. */
  pause: { questions: ClarifyingQuestion[]; checkpoint: LoopCheckpoint } | null;
}

/** Aviso a cada transição, para acompanhar a execução ao vivo. */
export interface LoopProgress {
  state: LoopState;
  iteration: number;
  goal: Goal;
  transition: LoopTransition;
}

export interface AgentLoopConfig {
  /** Máximo de voltas; a última sempre pede a resposta final. */
  maxIterations: number;
  /** A mesma ação repetida esta quantidade de vezes seguidas força a resposta. */
  maxRepeatedActions: number;
  /** Quantas vezes, no máximo, o agente pode pausar para perguntar. */
  maxQuestionRounds: number;
}

/** Limites de uma rodada de perguntas (estilo feature-concept). */
export const MAX_QUESTIONS_PER_ROUND = 4;
export const MAX_OPTIONS_PER_QUESTION = 4;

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
