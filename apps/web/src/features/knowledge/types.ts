// Contrato da API da base de conhecimento (spec 005). Sem Zod: fica leve.

export const DOCUMENT_STATUSES = [
  'pending',
  'processing',
  'ready',
  'failed',
] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export interface StatusCounts {
  pending: number;
  processing: number;
  ready: number;
  failed: number;
  total: number;
}

export interface KnowledgeCollection {
  id: string;
  name: string;
  description: string;
  documents: StatusCounts;
  chunkCount: number;
  lastIngestedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeCollectionDetail extends KnowledgeCollection {
  /** Versões de agentes que consultam a coleção. */
  usage: { versions: number; agents: number };
}

export interface KnowledgeDocument {
  id: string;
  collectionId: string;
  title: string;
  sourceType: 'text' | 'file';
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number;
  status: DocumentStatus;
  error: string | null;
  charCount: number | null;
  chunkCount: number | null;
  embeddingTokens: number | null;
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
}

export interface KnowledgeDocumentPage {
  items: KnowledgeDocument[];
  total: number;
  limit: number;
  offset: number;
}

export type RejectionReason =
  'unsupported_type' | 'invalid_content' | 'too_large' | 'empty' | 'duplicate';

export interface RejectedFile {
  fileName: string;
  reason: RejectionReason;
  message: string;
  documentId?: string;
}

export interface IngestionResult {
  documents: KnowledgeDocument[];
  rejected: RejectedFile[];
}

export interface KnowledgeSearchHit {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  collectionId: string;
  collectionName: string;
  chunkIndex: number;
  content: string;
  score: number;
}

export interface KnowledgeStatus {
  vectorStore: { reachable: boolean; indexReady: boolean };
  embedding: { configured: boolean; model: string; dimensions: number };
  chunks: number;
  vectors: number | null;
  diverged: boolean;
  reindexing: boolean;
  limits: {
    maxFileBytes: number;
    maxFiles: number;
    maxTextChars: number;
    searchTopK: number;
  };
}

export interface CollectionInput {
  name: string;
  description: string;
}

export function isProcessing(status: DocumentStatus): boolean {
  return status === 'pending' || status === 'processing';
}

/** Por que a ingestão está desligada agora (RF27), ou `null`. */
export function ingestionBlocker(status: KnowledgeStatus | undefined) {
  if (!status) return null;
  if (!status.vectorStore.reachable) {
    return 'O Pinecone não está respondendo. Rode `bun run infra:up` e recarregue a página.';
  }
  if (!status.embedding.configured) {
    return 'Falta a chave OPENAI_API_KEY na API para gerar os embeddings.';
  }
  return null;
}
