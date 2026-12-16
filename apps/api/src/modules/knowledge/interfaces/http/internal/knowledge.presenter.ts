import type { KnowledgeHit } from '../../../../../shared/knowledge/knowledge-ports.js';
import type {
  IngestionResult,
  KnowledgeCollection,
  KnowledgeDocument,
  KnowledgeDocumentDetail,
  Page,
} from '../../../knowledge.types.js';
import type {
  CollectionDetailResponse,
  CollectionResponse,
  DocumentDetailResponse,
  DocumentPageResponse,
  DocumentResponse,
  IngestionResponse,
  SearchResponse,
} from './dto/knowledge-response.dto.js';

export function presentCollection(
  collection: KnowledgeCollection,
): CollectionResponse {
  return {
    id: collection.id,
    name: collection.name,
    description: collection.description,
    documents: { ...collection.documents },
    chunkCount: collection.chunkCount,
    lastIngestedAt: collection.lastIngestedAt?.toISOString() ?? null,
    createdAt: collection.createdAt.toISOString(),
    updatedAt: collection.updatedAt.toISOString(),
  };
}

export function presentCollectionDetail(
  collection: KnowledgeCollection & {
    usage: { versions: number; agents: number };
  },
): CollectionDetailResponse {
  return { ...presentCollection(collection), usage: { ...collection.usage } };
}

export function presentDocument(document: KnowledgeDocument): DocumentResponse {
  return {
    id: document.id,
    collectionId: document.collectionId,
    title: document.title,
    sourceType: document.sourceType,
    fileName: document.fileName,
    mimeType: document.mimeType,
    sizeBytes: document.sizeBytes,
    status: document.status,
    error: document.error,
    charCount: document.charCount,
    chunkCount: document.chunkCount,
    embeddingTokens: document.embeddingTokens,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
    processedAt: document.processedAt?.toISOString() ?? null,
  };
}

export function presentDocumentDetail(
  document: KnowledgeDocumentDetail,
): DocumentDetailResponse {
  return {
    ...presentDocument(document),
    collectionName: document.collectionName,
    preview: document.preview.map((chunk) => ({ ...chunk })),
  };
}

export function presentDocumentPage(
  page: Page<KnowledgeDocument>,
): DocumentPageResponse {
  return {
    items: page.items.map(presentDocument),
    total: page.total,
    limit: page.limit,
    offset: page.offset,
  };
}

export function presentIngestion(result: IngestionResult): IngestionResponse {
  return {
    documents: result.documents.map(presentDocument),
    rejected: result.rejected.map((item) => ({ ...item })),
  };
}

export function presentSearch(hits: readonly KnowledgeHit[]): SearchResponse {
  return { items: hits.map((hit) => ({ ...hit })) };
}
