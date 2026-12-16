import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  createCollection,
  deleteCollection,
  deleteDocument,
  getCollection,
  getKnowledgeStatus,
  listCollections,
  listDocuments,
  pasteText,
  reindexKnowledge,
  searchKnowledge,
  updateCollection,
  uploadFiles,
} from './api';
import {
  isProcessing,
  type CollectionInput,
  type DocumentStatus,
} from './types';

/** Consulta enquanto há documento na fila ou processando (RF25). */
export const DOCUMENTS_POLL_MS = 2_000;
export const DOCUMENTS_PAGE_SIZE = 20;

export const knowledgeKeys = {
  all: ['knowledge'] as const,
  collections: () => [...knowledgeKeys.all, 'collections'] as const,
  collection: (id: string) => [...knowledgeKeys.collections(), id] as const,
  documents: (collectionId: string) =>
    [...knowledgeKeys.all, 'documents', collectionId] as const,
  documentPage: (
    collectionId: string,
    params: { page: number; status?: DocumentStatus },
  ) => [...knowledgeKeys.documents(collectionId), params] as const,
  status: () => [...knowledgeKeys.all, 'status'] as const,
};

export function useCollections() {
  return useQuery({
    queryKey: knowledgeKeys.collections(),
    queryFn: ({ signal }) => listCollections(signal),
    // Contagens mudam enquanto a ingestão roda.
    refetchInterval: (query) =>
      query.state.data?.items.some(
        (c) => c.documents.pending + c.documents.processing > 0,
      )
        ? DOCUMENTS_POLL_MS
        : false,
  });
}

export function useCollection(id: string) {
  return useQuery({
    queryKey: knowledgeKeys.collection(id),
    queryFn: ({ signal }) => getCollection(id, signal),
    refetchInterval: (query) => {
      const docs = query.state.data?.documents;
      return docs && docs.pending + docs.processing > 0
        ? DOCUMENTS_POLL_MS
        : false;
    },
  });
}

export function useDocuments(
  collectionId: string,
  page: number,
  status?: DocumentStatus,
) {
  return useQuery({
    queryKey: knowledgeKeys.documentPage(collectionId, { page, status }),
    queryFn: ({ signal }) =>
      listDocuments(
        collectionId,
        {
          limit: DOCUMENTS_PAGE_SIZE,
          offset: (page - 1) * DOCUMENTS_PAGE_SIZE,
          status,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
    // Com a aba oculta o TanStack Query não refaz.
    refetchInterval: (query) =>
      query.state.data?.items.some((doc) => isProcessing(doc.status))
        ? DOCUMENTS_POLL_MS
        : false,
  });
}

export function useKnowledgeStatus() {
  return useQuery({
    queryKey: knowledgeKeys.status(),
    queryFn: ({ signal }) => getKnowledgeStatus(signal),
    refetchInterval: (query) =>
      query.state.data?.reindexing ? DOCUMENTS_POLL_MS : false,
  });
}

function useInvalidateKnowledge() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: knowledgeKeys.all });
}

export function useCreateCollection() {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: (input: CollectionInput) => createCollection(input),
    onSuccess: invalidate,
  });
}

export function useUpdateCollection(id: string) {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: (input: Partial<CollectionInput>) =>
      updateCollection(id, input),
    onSuccess: invalidate,
  });
}

export function useDeleteCollection(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => deleteCollection(id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: knowledgeKeys.collection(id) });
      queryClient.removeQueries({ queryKey: knowledgeKeys.documents(id) });
      return queryClient.invalidateQueries({
        queryKey: knowledgeKeys.collections(),
      });
    },
  });
}

export function usePasteText(collectionId: string) {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: (input: { title: string; content: string }) =>
      pasteText(collectionId, input),
    onSuccess: invalidate,
  });
}

export function useUploadFiles(collectionId: string) {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: ({
      files,
      onProgress,
    }: {
      files: File[];
      onProgress?: (fraction: number) => void;
    }) => uploadFiles(collectionId, files, onProgress),
    onSuccess: invalidate,
  });
}

export function useDeleteDocument() {
  const invalidate = useInvalidateKnowledge();
  return useMutation({
    mutationFn: (documentId: string) => deleteDocument(documentId),
    onSuccess: invalidate,
  });
}

export function useSearchKnowledge() {
  return useMutation({ mutationFn: searchKnowledge });
}

export function useReindex() {
  const invalidate = useInvalidateKnowledge();
  return useMutation({ mutationFn: reindexKnowledge, onSuccess: invalidate });
}
