// Chamadas HTTP da base de conhecimento (API interna, spec 005).
import { apiRequest, apiUpload } from '@/lib/api-client';

import type {
  CollectionInput,
  DocumentStatus,
  IngestionResult,
  KnowledgeCollection,
  KnowledgeCollectionDetail,
  KnowledgeDocument,
  KnowledgeDocumentPage,
  KnowledgeSearchHit,
  KnowledgeStatus,
} from './types';

const id = encodeURIComponent;

export function listCollections(
  signal?: AbortSignal,
): Promise<{ items: KnowledgeCollection[] }> {
  return apiRequest('/knowledge/collections', { signal });
}

export function getCollection(
  collectionId: string,
  signal?: AbortSignal,
): Promise<KnowledgeCollectionDetail> {
  return apiRequest(`/knowledge/collections/${id(collectionId)}`, { signal });
}

export function createCollection(
  input: CollectionInput,
): Promise<KnowledgeCollection> {
  return apiRequest('/knowledge/collections', { method: 'POST', body: input });
}

export function updateCollection(
  collectionId: string,
  input: Partial<CollectionInput>,
): Promise<KnowledgeCollection> {
  return apiRequest(`/knowledge/collections/${id(collectionId)}`, {
    method: 'PATCH',
    body: input,
  });
}

export function deleteCollection(collectionId: string): Promise<void> {
  return apiRequest(`/knowledge/collections/${id(collectionId)}`, {
    method: 'DELETE',
  });
}

export function listDocuments(
  collectionId: string,
  params: { limit: number; offset: number; status?: DocumentStatus },
  signal?: AbortSignal,
): Promise<KnowledgeDocumentPage> {
  return apiRequest(`/knowledge/collections/${id(collectionId)}/documents`, {
    query: params,
    signal,
  });
}

export function pasteText(
  collectionId: string,
  input: { title: string; content: string },
): Promise<KnowledgeDocument> {
  return apiRequest(
    `/knowledge/collections/${id(collectionId)}/documents/text`,
    { method: 'POST', body: input },
  );
}

export function uploadFiles(
  collectionId: string,
  files: File[],
  onProgress?: (fraction: number) => void,
): Promise<IngestionResult> {
  const form = new FormData();
  for (const file of files) {
    form.append('files', file, file.name);
  }
  return apiUpload(
    `/knowledge/collections/${id(collectionId)}/documents/files`,
    form,
    { onProgress },
  );
}

export function deleteDocument(documentId: string): Promise<void> {
  return apiRequest(`/knowledge/documents/${id(documentId)}`, {
    method: 'DELETE',
  });
}

export function searchKnowledge(input: {
  query: string;
  collectionIds: string[];
  topK?: number;
}): Promise<{ items: KnowledgeSearchHit[] }> {
  return apiRequest('/knowledge/search', { method: 'POST', body: input });
}

export function getKnowledgeStatus(
  signal?: AbortSignal,
): Promise<KnowledgeStatus> {
  return apiRequest('/knowledge/status', { signal });
}

export function reindexKnowledge(): Promise<void> {
  return apiRequest('/knowledge/reindex', { method: 'POST' });
}
