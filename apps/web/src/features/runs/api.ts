// Chamadas HTTP de execuções (API interna, spec 002).
import { apiRequest } from '@/lib/api-client';

import type { ApprovalDecision, Run, RunPage, RunSummary } from './types';

export function createRun(
  agentId: string,
  body: { input?: string },
): Promise<RunSummary> {
  return apiRequest<RunSummary>(`/agents/${encodeURIComponent(agentId)}/runs`, {
    method: 'POST',
    body,
  });
}

export function listAgentRuns(
  agentId: string,
  params: { limit: number; offset: number },
  signal?: AbortSignal,
): Promise<RunPage> {
  return apiRequest<RunPage>(`/agents/${encodeURIComponent(agentId)}/runs`, {
    query: params,
    signal,
  });
}

export function answerRun(id: string, answers: string[]): Promise<Run> {
  return apiRequest<Run>(`/runs/${encodeURIComponent(id)}/answers`, {
    method: 'POST',
    body: { answers },
  });
}

/** Decisão sobre o plano proposto (spec 007). */
export function decideRunApproval(
  id: string,
  body: { decision: ApprovalDecision; feedback?: string },
): Promise<Run> {
  return apiRequest<Run>(`/runs/${encodeURIComponent(id)}/approval`, {
    method: 'POST',
    body,
  });
}

export function getRun(id: string, signal?: AbortSignal): Promise<Run> {
  return apiRequest<Run>(`/runs/${encodeURIComponent(id)}`, { signal });
}
