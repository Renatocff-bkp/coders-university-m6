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

/** Um passo do plano proposto (spec 007). */
export interface PlanStep {
  description: string;
  /** Ids das tools que o passo pretende usar (só as da versão). */
  tools: string[];
}

/**
 * Plano que o agente propõe na fase de planejamento, quando a versão exige
 * aprovação (spec 007). Nenhuma tool roda antes de alguém aprová-lo.
 */
export interface ProposedPlan {
  summary: string;
  steps: PlanStep[];
}

/** Limites de um plano proposto. */
export const MAX_PLAN_STEPS = 10;
export const PLAN_SUMMARY_LIMIT = 500;
export const PLAN_STEP_LIMIT = 300;

/** Fase do loop: planejar (sem tools, até a aprovação) ou executar. */
export type LoopPhaseKind = 'planning' | 'executing';

/** Decisão de quem revisou o plano que faz o loop continuar. */
export interface ApprovalDecision {
  decision: 'approve' | 'revise';
  /** Comentário do revisor; obrigatório em `revise`. */
  feedback: string | null;
}

/** Plano anterior e o pedido de ajuste, para a nova rodada de planejamento. */
export interface PlanRevision {
  plan: ProposedPlan;
  feedback: string;
}

/** O que o modelo enxerga da fase de planejamento numa volta. */
export interface PlanningPerception {
  /** Rodada de planejamento, a partir de 1. */
  round: number;
  /** Na revisão: o plano recusado e o comentário de quem revisou. */
  revision: PlanRevision | null;
  /** Tools que a execução poderá usar depois da aprovação (só para planejar). */
  availableTools: ToolSpec[];
}

/** Limites das notas da execução (memória de curto prazo, spec 004). */
export const MAX_NOTES = 20;
export const MAX_NOTE_KEY_LENGTH = 60;
export const MAX_NOTE_VALUE_LENGTH = 2_000;
export const MAX_NOTES_TOTAL_LENGTH = 8_000;

/** Uma memória de longo prazo do agente. */
export interface MemoryItem {
  id: string;
  content: string;
  createdAt: Date;
}

/** Resultado de uma operação de memória; falhas esperadas não lançam. */
export type MemoryOutcome<T> =
  { ok: true; value: T } | { ok: false; error: string };

/**
 * Memória de longo prazo do agente numa execução. As operações já vêm presas
 * ao agente e à Run: o modelo nunca informa a quem a memória pertence.
 */
export interface AgentMemory {
  /** As mais recentes, já cortadas pelos limites de itens e de caracteres. */
  items: MemoryItem[];
  /** Quantas memórias o agente tem no total (≥ `items.length`). */
  total: number;
  save(
    content: string,
  ): Promise<MemoryOutcome<{ id: string; duplicate: boolean }>>;
  search(query: string, limit: number): Promise<MemoryOutcome<MemoryItem[]>>;
  /** Aceita o id completo ou o prefixo curto mostrado na percepção. */
  forget(id: string): Promise<MemoryOutcome<{ id: string }>>;
}

/** Uma volta completa do loop, como fica no histórico. */
export interface LoopIteration {
  index: number;
  thought: string;
  action: LoopAction | null;
  observation: Observation | null;
  /** Volta em que o modelo perguntou ao usuário, com as respostas. */
  questions?: AnsweredQuestion[];
  /** Volta em que o modelo propôs um plano (spec 007). */
  plan?: ProposedPlan;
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
  /** Memória do agente; ausente ou nula: memória desligada. */
  memory?: PerceptionMemory | null;
  /**
   * Fase de planejamento (spec 007): sem tools, a decisão esperada é propor
   * um plano. Ausente ou nula: fase de execução.
   */
  planning?: PlanningPerception | null;
  /** Plano aprovado por quem revisou; guia a execução (spec 007). */
  approvedPlan?: ProposedPlan | null;
}

/** O que o modelo enxerga das memórias numa volta. */
export interface PerceptionMemory {
  items: MemoryItem[];
  /** Total de memórias do agente (pode ser maior que `items`). */
  total: number;
  /** Notas da execução atual (chave → valor). */
  notes: Record<string, string>;
}

export type Decision = (
  | { kind: 'final_answer'; thought: string; answer: string }
  | { kind: 'use_tool'; thought: string; tool: string; input: unknown }
  | { kind: 'ask_user'; thought: string; questions: ClarifyingQuestion[] }
  | { kind: 'propose_plan'; thought: string; plan: ProposedPlan }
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
 * (resposta explica o bloqueio), voltas esgotadas, pausada esperando o
 * usuário responder perguntas (`needs_input`) ou revisar o plano
 * (`needs_approval`), ou o planejamento acabou sem plano (`no_plan`).
 */
export type LoopStopReason =
  | 'goal_achieved'
  | 'goal_blocked'
  | 'max_iterations'
  | 'needs_input'
  | 'needs_approval'
  | 'no_plan';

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
  /** Notas da execução (ausente em checkpoints anteriores à memória). */
  notes?: Record<string, string>;
  // Aprovação (spec 007). Ausentes em checkpoints anteriores: fase de
  // execução, pausa por perguntas e orçamento de voltas a partir da 1.
  phase?: LoopPhaseKind;
  /** Por que pausou: respostas às perguntas ou revisão do plano. */
  awaiting?: 'answers' | 'approval';
  /** Primeira volta da fase atual (cada fase tem `maxIterations` voltas). */
  phaseStartIteration?: number;
  /** Planos propostos até aqui. */
  planRounds?: number;
  /** Plano esperando a decisão de quem revisa. */
  pendingPlan?: ProposedPlan | null;
  approvedPlan?: ProposedPlan | null;
  revision?: PlanRevision | null;
}

/**
 * Retomada depois da pausa: o checkpoint salvo e as respostas, na ordem, ou
 * a decisão sobre o plano (spec 007).
 */
export interface LoopResume {
  checkpoint: LoopCheckpoint;
  answers: string[];
  approval?: ApprovalDecision | null;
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
  /** Notas da execução ao terminar (vazio com a memória desligada). */
  notes: Record<string, string>;
  /**
   * Com `needs_input`: as perguntas e o checkpoint para retomar. Com
   * `needs_approval`: o plano proposto (perguntas vazias) e o checkpoint.
   */
  pause: {
    questions: ClarifyingQuestion[];
    plan?: ProposedPlan;
    checkpoint: LoopCheckpoint;
  } | null;
}

/** Aviso a cada transição, para acompanhar a execução ao vivo. */
export interface LoopProgress {
  notes: Record<string, string>;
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
