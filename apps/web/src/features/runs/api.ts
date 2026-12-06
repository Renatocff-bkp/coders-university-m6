// Chamadas HTTP de execuções (API interna, spec 002).
import { apiRequest } from '@/lib/api-client';

import type { Run, RunPage, RunSummary } from './types';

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

export function getRun(id: string, signal?: AbortSignal): Promise<Run> {
  return apiRequest<Run>(`/runs/${encodeURIComponent(id)}`, { signal });
}
