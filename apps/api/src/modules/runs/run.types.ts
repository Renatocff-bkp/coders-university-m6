// Tipos do domínio de execuções (spec 002). Independentes de HTTP.

export const RUN_STATUSES = [
  'queued',
  'running',
  /** Pausada: o agente fez perguntas e espera as respostas do usuário. */
  'waiting_input',
  /** Pausada: o agente propôs um plano e espera a revisão (spec 007). */
  'waiting_approval',
  'succeeded',
  'failed',
  'cancelled',
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const RUN_TRIGGERS = ['manual', 'cron', 'agent'] as const;
export type RunTrigger = (typeof RUN_TRIGGERS)[number];

export const ACTIVE_RUN_STATUSES = [
  'queued',
  'running',
  'waiting_input',
  'waiting_approval',
] as const;

/** Campos comuns da Run, sem a entrada e a saída completas. */
interface RunBase {
  id: string;
  agentId: string;
  status: RunStatus;
  trigger: RunTrigger;
  /** Número da versão executada. */
  version: number;
  error: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  durationMs: number | null;
  scheduledFor: Date | null;
  /** Run que disparou esta (trigger `agent`). */
  parentRunId: string | null;
  /** Posição na cadeia de agentes (0 = Run iniciada fora de uma cadeia). */
  chainDepth: number;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export interface RunSummary extends RunBase {
  inputPreview: string;
  outputPreview: string | null;
}

export const RUN_STEP_TYPES = [
  'perception',
  'model',
  'tool_call',
  'tool_result',
  'error',
] as const;

export const LOOP_PHASES = ['perceive', 'reason', 'act', 'observe'] as const;
export type LoopPhase = (typeof LOOP_PHASES)[number];

/** Estados da máquina do loop (espelha src/shared/agent-loop). */
export const LOOP_STATES = [
  'idle',
  'perceiving',
  'reasoning',
  'acting',
  'observing',
  'waiting_user',
  'waiting_approval',
  'completed',
  'stopped',
  'failed',
] as const;
export type LoopState = (typeof LOOP_STATES)[number];

export const GOAL_STATUSES = [
  'pending',
  'in_progress',
  'achieved',
  'blocked',
] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const LOOP_TRANSITION_EVENTS = [
  'start',
  'iterate',
  'perceived',
  'tool_chosen',
  'answered',
  'forced_stop',
  'acted',
  'asked',
  'resumed',
  'error',
  'plan_proposed',
  'approved',
  'revision_requested',
  'cancelled',
  'tool_refused',
] as const;
export type LoopTransitionEvent = (typeof LOOP_TRANSITION_EVENTS)[number];

/** Estado atual do loop e objetivo da Run. */
export interface RunLoop {
  /** Notas da execução (memória de curto prazo); ausente: não altera. */
  notes?: Record<string, string>;
  state: LoopState;
  objective: string;
  goalStatus: GoalStatus;
  progress: string;
}

/** Transição da máquina de estados do loop. */
export interface RunTransition {
  index: number;
  from: LoopState;
  to: LoopState;
  event: LoopTransitionEvent;
  iteration: number;
  reason: string;
}

export interface RunStep {
  index: number;
  type: (typeof RUN_STEP_TYPES)[number];
  /** Fase do loop do agente; nulo em passos anteriores ao loop. */
  phase: LoopPhase | null;
  /** Volta do loop, a partir de 1; nulo em passos anteriores ao loop. */
  iteration: number | null;
  text: string;
  inputTokens: number | null;
  outputTokens: number | null;
  finishReason: string | null;
}

/** Pergunta do agente ao usuário (uma rodada pode ter várias). */
export interface RunQuestion {
  /** Rodada de perguntas, a partir de 1. */
  round: number;
  /** Posição na rodada, a partir de 0. */
  index: number;
  question: string;
  /** Sugestões; o usuário pode responder com outro texto. */
  options: string[];
  answer: string | null;
  answeredAt: Date | null;
}

/** Passo de um plano proposto (spec 007). */
export interface RunPlanStep {
  description: string;
  tools: string[];
}

export const APPROVAL_DECISIONS = ['approve', 'revise', 'cancel'] as const;
export type ApprovalDecisionKind = (typeof APPROVAL_DECISIONS)[number];

/** Rodada de revisão do plano: o plano proposto e a decisão (spec 007). */
export interface RunApproval {
  /** Rodada, a partir de 1. */
  round: number;
  summary: string;
  steps: RunPlanStep[];
  /** Nula enquanto aguarda a revisão. */
  decision: ApprovalDecisionKind | null;
  feedback: string | null;
  decidedAt: Date | null;
  createdAt: Date;
}

/** Decisão sobre o plano pendente, como chega de quem revisa. */
export interface ApprovalInput {
  decision: ApprovalDecisionKind;
  feedback?: string | null;
}

export interface Run extends RunBase {
  input: string;
  output: string | null;
  finishReason: string | null;
  totalTokens: number | null;
  model: string;
  agent: { id: string; name: string };
  steps: RunStep[];
  /** Nulo em Runs anteriores ao loop ou que ainda não começaram. */
  loop: RunLoop | null;
  transitions: RunTransition[];
  /** Perguntas feitas ao usuário, de todas as rodadas, em ordem. */
  questions: RunQuestion[];
  /** Rodadas de revisão do plano (spec 007), em ordem; vazio sem aprovação. */
  approvals: RunApproval[];
  /** Quem acionou esta Run (trigger `agent`); nulo nas demais. */
  parentRun: { id: string; agent: { id: string; name: string } } | null;
  /** Agentes que esta Run acionou ao terminar, com o que receberam e devolveram. */
  handoffs: RunHandoff[];
  /** Notas da execução (chave → valor); {} sem memória ou sem notas. */
  notes: Record<string, string>;
  /** Memórias de longo prazo gravadas por esta Run (preenchido pelo service). */
  memoriesSaved: { id: string; content: string }[];
}

/**
 * Acionamento de outro agente (trigger `agent`): a Run filha, a entrada que
 * ela recebeu (a saída desta) e o que devolveu. Lido da própria Run filha,
 * então acompanha o status dela.
 */
export interface RunHandoff {
  runId: string;
  agent: { id: string; name: string };
  status: RunStatus;
  input: string;
  output: string | null;
  error: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export interface RunPage {
  items: RunSummary[];
  total: number;
  limit: number;
  offset: number;
}

/** O que o executor precisa para rodar uma Run: a versão gravada nela. */
export interface RunExecution {
  runId: string;
  agentId: string;
  agentName: string;
  trigger: RunTrigger;
  input: string;
  version: {
    id: string;
    number: number;
    instructions: string;
    model: string;
    tools: string[];
    objective: string;
    temperature: number | null;
    executionMode: 'loop' | 'single_shot';
    /** Coleções lidas por `knowledge_search` (spec 005). */
    knowledgeCollectionIds: string[];
    /** Exige aprovação do plano antes de executar (spec 007). */
    requiresApproval: boolean;
  };
  chainDepth: number;
  startedAt: Date;
  /** Memória do agente ligada (`agent_configs.memory_enabled`). */
  memoryEnabled: boolean;
  /**
   * Retomada depois das respostas do usuário ou da decisão sobre o plano
   * (null na primeira execução).
   */
  resume: {
    checkpoint: unknown;
    answers: string[];
    approval: {
      decision: 'approve' | 'revise';
      feedback: string | null;
    } | null;
  } | null;
}

export interface RunOutcome {
  output: string | null;
  error: string | null;
  finishReason: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  costUsd: number | null;
  finishedAt: Date;
  durationMs: number;
  steps: Omit<RunStep, 'index'>[];
  loop: RunLoop | null;
  transitions: RunTransition[];
  /**
   * O agente pausou: para perguntar (grava as perguntas) ou para a revisão do
   * plano (`plan`, spec 007), sempre com o checkpoint.
   */
  pause: {
    questions: { question: string; options: string[] }[];
    plan: { summary: string; steps: RunPlanStep[] } | null;
    checkpoint: unknown;
  } | null;
}

export interface NewRun {
  agentId: string;
  agentVersionId: string;
  /** Número da versão, só para a resposta (não é gravado). */
  versionNumber: number;
  trigger: RunTrigger;
  input: string;
}

export interface NewCronRun extends NewRun {
  trigger: 'cron';
  scheduledFor: Date;
  /** Preenchido quando o disparo já nasce `failed` (RF10). */
  error: string | null;
}

export interface NewAgentTriggeredRun extends NewRun {
  trigger: 'agent';
  parentRunId: string;
  chainDepth: number;
  /** Preenchido quando a Run já nasce `failed` (alvo sem modelo ou chave). */
  error: string | null;
}

/** Fim de uma Run desta instância, para quem reage (trigger `agent`). */
export interface RunCompletion {
  runId: string;
  agentId: string;
  status: 'succeeded' | 'failed';
  output: string | null;
  chainDepth: number;
}
