import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { PAGE_SIZE, pageToOffset } from '@/features/agents/search-params';

import { forgetAgentMemory, listAgentMemories } from './api';

export const memoryKeys = {
  all: (agentId: string) => ['agents', 'memories', agentId] as const,
  list: (agentId: string, params: { page: number }) =>
    [...memoryKeys.all(agentId), 'list', params] as const,
};

export function useAgentMemories(agentId: string, page: number) {
  return useQuery({
    queryKey: memoryKeys.list(agentId, { page }),
    queryFn: ({ signal }) =>
      listAgentMemories(
        agentId,
        { limit: PAGE_SIZE, offset: pageToOffset(page) },
        signal,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useForgetMemory(agentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (memoryId: string) => forgetAgentMemory(agentId, memoryId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: memoryKeys.all(agentId) }),
  });
}
