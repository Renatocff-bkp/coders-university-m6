// Contrato das execuções (espelha os DTOs da API interna, spec 002).

export const RUN_STATUSES = [
  'queued',
  'running',
  'waiting_input',
  'waiting_approval',
  'succeeded',
  'failed',
  'cancelled',
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export type RunTrigger = 'manual' | 'cron' | 'agent';

export const RUN_INPUT_MAX = 20_000;
export const DEFAULT_RUN_INPUT =
  'Execute sua tarefa conforme as suas instruções.';

interface RunBase {
  id: string;
  agentId: string;
  status: RunStatus;
  trigger: RunTrigger;
  version: number;
  error: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  durationMs: number | null;
  scheduledFor: string | null;
  /** Run que disparou esta (trigger 'agent'). */
  parentRunId: string | null;
  chainDepth: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface RunSummary extends RunBase {
  inputPreview: string;
  outputPreview: string | null;
}

export const LOOP_PHASES = ['perceive', 'reason', 'act', 'observe'] as const;
export type LoopPhase = (typeof LOOP_PHASES)[number];

export interface RunStep {
  index: number;
  type: 'perception' | 'model' | 'tool_call' | 'tool_result' | 'error';
  /** Fase do loop (Perceber, Raciocinar, Agir, Observar); null em Runs antigas. */
  phase: LoopPhase | null;
  /** Volta do loop, a partir de 1; null em Runs antigas. */
  iteration: number | null;
  text: string;
  inputTokens: number | null;
  outputTokens: number | null;
  finishReason: string | null;
}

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

export type GoalStatus = 'pending' | 'in_progress' | 'achieved' | 'blocked';

export type LoopTransitionEvent =
  | 'start'
  | 'iterate'
  | 'perceived'
  | 'tool_chosen'
  | 'answered'
  | 'forced_stop'
  | 'acted'
  | 'asked'
  | 'resumed'
  | 'error'
  | 'plan_proposed'
  | 'approved'
  | 'revision_requested'
  | 'cancelled'
  | 'tool_refused';

/** Estado atual do loop e objetivo da execução (ao vivo enquanto roda). */
export interface RunLoop {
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

/** Pergunta do agente ao usuário (uma rodada tem até 4). */
export interface RunQuestion {
  round: number;
  index: number;
  question: string;
  /** Opções sugeridas; vazio quando a resposta é livre. */
  options: string[];
  answer: string | null;
  answeredAt: string | null;
}

export const RUN_ANSWER_MAX = 2_000;

/** Passo do plano proposto pelo agente (spec 007). */
export interface RunPlanStep {
  description: string;
  /** Ferramentas que o passo pretende usar. */
  tools: string[];
}

export type ApprovalDecision = 'approve' | 'revise' | 'cancel';

/** Rodada de revisão do plano: o plano e a decisão (nula enquanto aguarda). */
export interface RunApproval {
  round: number;
  summary: string;
  steps: RunPlanStep[];
  decision: ApprovalDecision | null;
  feedback: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export const APPROVAL_FEEDBACK_MAX = 2_000;

export interface Run extends RunBase {
  input: string;
  output: string | null;
  finishReason: string | null;
  totalTokens: number | null;
  model: string;
  agent: { id: string; name: string };
  steps: RunStep[];
  /** Nulo em execuções anteriores ao loop ou que ainda não começaram. */
  loop: RunLoop | null;
  transitions: RunTransition[];
  /** Perguntas feitas ao usuário, de todas as rodadas. */
  questions: RunQuestion[];
  /** Rodadas de revisão do plano (spec 007); vazio sem aprovação. */
  approvals: RunApproval[];
  /** Quem acionou esta execução (trigger `agent`). */
  parentRun: { id: string; agent: { id: string; name: string } } | null;
  /** Agentes que esta execução acionou ao terminar. */
  handoffs: RunHandoff[];
  /** Notas da execução (memória de curto prazo, spec 004). */
  notes: Record<string, string>;
  /** Memórias de longo prazo gravadas por esta execução. */
  memoriesSaved: { id: string; content: string }[];
}

/** Acionamento de outro agente: o que foi enviado e o que ele devolveu. */
export interface RunHandoff {
  runId: string;
  agent: { id: string; name: string };
  status: RunStatus;
  input: string;
  /** Nulo até o agente acionado terminar (ou se falhou). */
  output: string | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface RunPage {
  items: RunSummary[];
  total: number;
  limit: number;
  offset: number;
}

/** Perguntas da rodada em aberto (sem resposta) de uma Run que espera o usuário. */
export function pendingQuestions(run: Run): RunQuestion[] {
  if (run.status !== 'waiting_input') return [];
  return run.questions.filter((question) => question.answer === null);
}

/** Plano esperando revisão (a última rodada, sem decisão), ou null. */
export function pendingApproval(run: Run): RunApproval | null {
  if (run.status !== 'waiting_approval') return null;
  const last = run.approvals.at(-1);
  return last && last.decision === null ? last : null;
}

/** Ainda há algo a acompanhar: a execução ou um agente que ela acionou. */
export function isTrackedRun(run: Run): boolean {
  return isActiveRun(run) || run.handoffs.some(isActiveRun);
}

/** Em andamento: na fila ou executando (a tela consulta de novo sozinha). */
export function isActiveRun(run: { status: RunStatus }): boolean {
  return run.status === 'queued' || run.status === 'running';
}
