import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { PAGE_SIZE, pageToOffset } from '@/features/agents/search-params';

import {
  answerRun,
  createRun,
  decideRunApproval,
  getRun,
  listAgentRuns,
} from './api';
import { isActiveRun, isTrackedRun, type ApprovalDecision } from './types';

/** Intervalos de atualização enquanto há execução em andamento (RF25/RF26). */
export const RUN_POLL_MS = 2_000;
export const RUNS_LIST_POLL_MS = 5_000;

export const runKeys = {
  all: ['runs'] as const,
  lists: (agentId: string) => [...runKeys.all, 'list', agentId] as const,
  list: (agentId: string, params: { page: number }) =>
    [...runKeys.lists(agentId), params] as const,
  detail: (id: string) => [...runKeys.all, 'detail', id] as const,
};

export function useAgentRuns(agentId: string, page: number) {
  return useQuery({
    queryKey: runKeys.list(agentId, { page }),
    queryFn: ({ signal }) =>
      listAgentRuns(
        agentId,
        { limit: PAGE_SIZE, offset: pageToOffset(page) },
        signal,
      ),
    placeholderData: keepPreviousData,
    // Com a aba oculta o TanStack Query não refaz (RNF7).
    refetchInterval: (query) =>
      query.state.data?.items.some(isActiveRun) ? RUNS_LIST_POLL_MS : false,
  });
}

export function useRun(id: string) {
  return useQuery({
    queryKey: runKeys.detail(id),
    queryFn: ({ signal }) => getRun(id, signal),
    refetchInterval: (query) =>
      query.state.data && isTrackedRun(query.state.data) ? RUN_POLL_MS : false,
  });
}

export function useCreateRun(agentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: string) =>
      createRun(agentId, input.trim() ? { input } : {}),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: runKeys.lists(agentId) }),
  });
}

/** Responde as perguntas; a Run volta para a fila e a tela retoma a consulta. */
/** Aprovar, pedir ajustes ou cancelar o plano de uma execução (spec 007). */
export function useDecideRunApproval(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { decision: ApprovalDecision; feedback?: string }) =>
      decideRunApproval(runId, body),
    onSuccess: (run) => {
      queryClient.setQueryData(runKeys.detail(runId), run);
      return queryClient.invalidateQueries({
        queryKey: runKeys.lists(run.agentId),
      });
    },
  });
}

export function useAnswerRun(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (answers: string[]) => answerRun(runId, answers),
    onSuccess: (run) => {
      queryClient.setQueryData(runKeys.detail(runId), run);
      return queryClient.invalidateQueries({
        queryKey: runKeys.lists(run.agentId),
      });
    },
  });
}
