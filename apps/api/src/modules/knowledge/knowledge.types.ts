// Tipos de domínio da base de conhecimento (spec 005).

export const KNOWLEDGE_FORMATS = [
  'markdown',
  'text',
  'pdf',
  'docx',
  'doc',
] as const;
export type KnowledgeFormat = (typeof KNOWLEDGE_FORMATS)[number];

export const DOCUMENT_STATUSES = [
  'pending',
  'processing',
  'ready',
  'failed',
] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export type DocumentSourceType = 'text' | 'file';

export interface DocumentCounts {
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
  namespace: string;
  createdAt: Date;
  updatedAt: Date;
  documents: DocumentCounts;
  chunkCount: number;
  lastIngestedAt: Date | null;
}

export interface KnowledgeDocument {
  id: string;
  collectionId: string;
  title: string;
  sourceType: DocumentSourceType;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number;
  status: DocumentStatus;
  error: string | null;
  charCount: number | null;
  chunkCount: number | null;
  embeddingTokens: number | null;
  createdAt: Date;
  updatedAt: Date;
  processedAt: Date | null;
}

export interface ChunkPreview {
  chunkIndex: number;
  content: string;
}

export interface KnowledgeDocumentDetail extends KnowledgeDocument {
  collectionName: string;
  preview: ChunkPreview[];
}

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface DocumentListQuery {
  limit: number;
  offset: number;
  status?: DocumentStatus;
  search?: string;
}

export interface CollectionInput {
  name: string;
  description?: string;
}

export interface CollectionPatch {
  name?: string;
  description?: string;
}

/** Arquivo recebido na requisição (o buffer fica só em memória, D9). */
export interface IncomingFile {
  originalName: string;
  mimeType: string;
  size: number;
  buffer: Buffer;
}

export const REJECTION_REASONS = [
  'unsupported_type',
  'invalid_content',
  'too_large',
  'empty',
  'duplicate',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

export interface RejectedFile {
  fileName: string;
  reason: RejectionReason;
  message: string;
  /** Documento existente, quando `reason = duplicate`. */
  documentId?: string;
}

export interface IngestionResult {
  documents: KnowledgeDocument[];
  rejected: RejectedFile[];
}

/** O que o executor processa; o conteúdo bruto nunca vai para o banco. */
export type IngestionSource =
  | { kind: 'text'; text: string }
  | { kind: 'file'; format: KnowledgeFormat; buffer: Buffer };

export interface IngestionJob {
  documentId: string;
  source: IngestionSource;
}

export interface KnowledgeSearchQuery {
  query: string;
  collectionIds: string[];
  topK?: number;
}

export interface IndexStatus {
  vectorStore: { reachable: boolean; indexReady: boolean };
  embedding: { configured: boolean; model: string; dimensions: number };
  chunks: number;
  vectors: number | null;
  diverged: boolean;
  reindexing: boolean;
}

/** Trecho pronto para indexar (vetor já gerado). */
export interface ChunkRecord {
  id: string;
  chunkIndex: number;
  content: string;
  embedding: number[];
}
