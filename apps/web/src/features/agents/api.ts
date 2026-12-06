// Chamadas HTTP do contexto de agentes (API interna, spec 001).
import { apiRequest } from '@/lib/api-client';

import type {
  Agent,
  AgentPage,
  AgentStatusFilter,
  CreateAgentRequest,
  UpdateAgentRequest,
} from './types';

export function listAgents(
  params: { status: AgentStatusFilter; limit: number; offset: number },
  signal?: AbortSignal,
): Promise<AgentPage> {
  return apiRequest<AgentPage>('/agents', { query: params, signal });
}

export function getAgent(id: string, signal?: AbortSignal): Promise<Agent> {
  return apiRequest<Agent>(`/agents/${encodeURIComponent(id)}`, { signal });
}

export function createAgent(body: CreateAgentRequest): Promise<Agent> {
  return apiRequest<Agent>('/agents', { method: 'POST', body });
}

export function updateAgent(
  id: string,
  body: UpdateAgentRequest,
): Promise<Agent> {
  return apiRequest<Agent>(`/agents/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body,
  });
}

export function archiveAgent(id: string): Promise<void> {
  return apiRequest<void>(`/agents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
