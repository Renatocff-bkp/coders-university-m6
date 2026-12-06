// Contrato das execuções (espelha os DTOs da API interna, spec 002).

export const RUN_STATUSES = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export type RunTrigger = 'manual' | 'cron';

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
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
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

export function isActiveRun(run: { status: RunStatus }): boolean {
  return run.status === 'queued' || run.status === 'running';
}
