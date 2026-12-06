// Tipos do domínio de execuções (spec 002). Independentes de HTTP.

export const RUN_STATUSES = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const RUN_TRIGGERS = ['manual', 'cron'] as const;
export type RunTrigger = (typeof RUN_TRIGGERS)[number];

export const ACTIVE_RUN_STATUSES = ['queued', 'running'] as const;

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
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export interface RunSummary extends RunBase {
  inputPreview: string;
  outputPreview: string | null;
}

export interface RunStep {
  index: number;
  type: 'model' | 'tool_call' | 'tool_result' | 'error';
  text: string;
  inputTokens: number | null;
  outputTokens: number | null;
  finishReason: string | null;
}

export interface Run extends RunBase {
  input: string;
  output: string | null;
  finishReason: string | null;
  totalTokens: number | null;
  model: string;
  agent: { id: string; name: string };
  steps: RunStep[];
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
  version: { id: string; number: number; instructions: string; model: string };
  startedAt: Date;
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
