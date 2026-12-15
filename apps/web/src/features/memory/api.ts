// Chamadas HTTP da memória dos agentes (API interna, spec 004).
import { apiRequest } from '@/lib/api-client';

import type { AgentMemoryPage } from './types';

export function listAgentMemories(
  agentId: string,
  params: { limit: number; offset: number },
  signal?: AbortSignal,
): Promise<AgentMemoryPage> {
  return apiRequest<AgentMemoryPage>(
    `/agents/${encodeURIComponent(agentId)}/memories`,
    { query: params, signal },
  );
}

export function forgetAgentMemory(
  agentId: string,
  memoryId: string,
): Promise<void> {
  return apiRequest<void>(
    `/agents/${encodeURIComponent(agentId)}/memories/${encodeURIComponent(memoryId)}`,
    { method: 'DELETE' },
  );
}
