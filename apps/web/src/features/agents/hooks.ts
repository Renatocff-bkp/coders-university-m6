import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  archiveAgent,
  createAgent,
  getAgent,
  getAgentVersion,
  listAgents,
  listAgentVersions,
  updateAgent,
} from './api';
import type {
  Agent,
  AgentStatusFilter,
  CreateAgentRequest,
  UpdateAgentRequest,
} from './types';
import { PAGE_SIZE, pageToOffset } from './search-params';

export const agentKeys = {
  all: ['agents'] as const,
  lists: () => [...agentKeys.all, 'list'] as const,
  list: (params: { status: AgentStatusFilter; page: number }) =>
    [...agentKeys.lists(), params] as const,
  activeOptions: () => [...agentKeys.lists(), 'active-options'] as const,
  detail: (id: string) => [...agentKeys.all, 'detail', id] as const,
  versions: (id: string) => [...agentKeys.all, 'versions', id] as const,
  versionList: (id: string, params: { page: number }) =>
    [...agentKeys.versions(id), 'list', params] as const,
  version: (id: string, number: number) =>
    [...agentKeys.versions(id), 'detail', number] as const,
};

export function useAgents({
  status,
  page,
}: {
  status: AgentStatusFilter;
  page: number;
}) {
  return useQuery({
    queryKey: agentKeys.list({ status, page }),
    queryFn: ({ signal }) =>
      listAgents(
        { status, limit: PAGE_SIZE, offset: pageToOffset(page) },
        signal,
      ),
    placeholderData: keepPreviousData,
  });
}

/** Limite da API por página; o dropdown do trigger Agent lista até isto. */
export const ACTIVE_OPTIONS_LIMIT = 100;

/** Agentes ativos (id e nome) para o dropdown do trigger Agent. */
export function useActiveAgentOptions(enabled = true) {
  return useQuery({
    queryKey: agentKeys.activeOptions(),
    queryFn: ({ signal }) =>
      listAgents(
        { status: 'active', limit: ACTIVE_OPTIONS_LIMIT, offset: 0 },
        signal,
      ),
    select: (page) =>
      page.items
        .map((agent) => ({ id: agent.id, name: agent.name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    enabled,
  });
}

export function useAgent(id: string) {
  return useQuery({
    queryKey: agentKeys.detail(id),
    queryFn: ({ signal }) => getAgent(id, signal),
  });
}

export function useCreateAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAgentRequest) => createAgent(body),
    onSuccess: (agent) => {
      queryClient.setQueryData(agentKeys.detail(agent.id), agent);
      return queryClient.invalidateQueries({ queryKey: agentKeys.lists() });
    },
  });
}

export function useUpdateAgent(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateAgentRequest) => updateAgent(id, body),
    onSuccess: (agent) => {
      queryClient.setQueryData(agentKeys.detail(id), agent);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: agentKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: agentKeys.versions(id) }),
      ]);
    },
  });
}

export function useArchiveAgent(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => archiveAgent(id),
    onSuccess: async () => {
      // O DELETE responde 204: o detalhe é recarregado para mostrar o arquivado.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: agentKeys.detail(id) }),
        queryClient.invalidateQueries({ queryKey: agentKeys.lists() }),
      ]);
    },
  });
}

/** Lê o agente fresco do servidor (usado para distinguir os dois `409`). */
export function useFetchAgent() {
  const queryClient = useQueryClient();
  return (id: string): Promise<Agent> =>
    queryClient.fetchQuery({
      queryKey: agentKeys.detail(id),
      queryFn: ({ signal }) => getAgent(id, signal),
      staleTime: 0,
    });
}

export function useAgentVersions(id: string, page: number) {
  return useQuery({
    queryKey: agentKeys.versionList(id, { page }),
    queryFn: ({ signal }) =>
      listAgentVersions(
        id,
        { limit: PAGE_SIZE, offset: pageToOffset(page) },
        signal,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useAgentVersion(id: string, number: number) {
  return useQuery({
    queryKey: agentKeys.version(id, number),
    queryFn: ({ signal }) => getAgentVersion(id, number, signal),
    // Versões são imutáveis (spec 002, RF1).
    staleTime: Infinity,
  });
}
