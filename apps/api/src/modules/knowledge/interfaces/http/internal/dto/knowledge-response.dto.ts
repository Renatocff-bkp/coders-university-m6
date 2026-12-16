import { z } from '../../../../../agents/interfaces/http/internal/dto/zod.js';
import {
  DOCUMENT_STATUSES,
  REJECTION_REASONS,
} from '../../../../knowledge.types.js';

const counts = z.object({
  pending: z.number().int().min(0),
  processing: z.number().int().min(0),
  ready: z.number().int().min(0),
  failed: z.number().int().min(0),
  total: z.number().int().min(0),
});

export const collectionResponseSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string(),
    documents: counts,
    chunkCount: z.number().int().min(0),
    lastIngestedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'KnowledgeCollection' });

export const collectionDetailResponseSchema = collectionResponseSchema
  .extend({
    usage: z
      .object({
        versions: z.number().int().min(0),
        agents: z.number().int().min(0),
      })
      .meta({ description: 'Versões de agentes que consultam a coleção' }),
  })
  .meta({ id: 'KnowledgeCollectionDetail' });

export const collectionListResponseSchema = z
  .object({ items: z.array(collectionResponseSchema) })
  .meta({ id: 'KnowledgeCollectionList' });

export const documentResponseSchema = z
  .object({
    id: z.uuid(),
    collectionId: z.uuid(),
    title: z.string(),
    sourceType: z.enum(['text', 'file']),
    fileName: z.string().nullable(),
    mimeType: z.string().nullable(),
    sizeBytes: z.number().int().min(0),
    status: z.enum(DOCUMENT_STATUSES),
    error: z.string().nullable(),
    charCount: z.number().int().nullable(),
    chunkCount: z.number().int().nullable(),
    embeddingTokens: z.number().int().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    processedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'KnowledgeDocument' });

export const documentDetailResponseSchema = documentResponseSchema
  .extend({
    collectionName: z.string(),
    preview: z.array(
      z.object({ chunkIndex: z.number().int(), content: z.string() }),
    ),
  })
  .meta({ id: 'KnowledgeDocumentDetail' });

export const documentPageResponseSchema = z
  .object({
    items: z.array(documentResponseSchema),
    total: z.number().int().min(0),
    limit: z.number().int().min(1),
    offset: z.number().int().min(0),
  })
  .meta({ id: 'KnowledgeDocumentPage' });

export const ingestionResponseSchema = z
  .object({
    documents: z.array(documentResponseSchema),
    rejected: z.array(
      z.object({
        fileName: z.string(),
        reason: z.enum(REJECTION_REASONS),
        message: z.string(),
        documentId: z.uuid().optional(),
      }),
    ),
  })
  .meta({ id: 'KnowledgeIngestion' });

export const searchResponseSchema = z
  .object({
    items: z.array(
      z.object({
        chunkId: z.uuid(),
        documentId: z.uuid(),
        documentTitle: z.string(),
        collectionId: z.uuid(),
        collectionName: z.string(),
        chunkIndex: z.number().int(),
        content: z.string(),
        score: z.number(),
      }),
    ),
  })
  .meta({ id: 'KnowledgeSearchResult' });

export const statusResponseSchema = z
  .object({
    vectorStore: z.object({
      reachable: z.boolean(),
      indexReady: z.boolean(),
    }),
    embedding: z.object({
      configured: z.boolean(),
      model: z.string(),
      dimensions: z.number().int(),
    }),
    chunks: z.number().int().min(0),
    vectors: z.number().int().min(0).nullable(),
    diverged: z.boolean(),
    reindexing: z.boolean(),
    limits: z.object({
      maxFileBytes: z.number().int(),
      maxFiles: z.number().int(),
      maxTextChars: z.number().int(),
      searchTopK: z.number().int(),
    }),
  })
  .meta({ id: 'KnowledgeStatus' });

export type CollectionResponse = z.infer<typeof collectionResponseSchema>;
export type CollectionDetailResponse = z.infer<
  typeof collectionDetailResponseSchema
>;
export type DocumentResponse = z.infer<typeof documentResponseSchema>;
export type DocumentDetailResponse = z.infer<
  typeof documentDetailResponseSchema
>;
export type DocumentPageResponse = z.infer<typeof documentPageResponseSchema>;
export type IngestionResponse = z.infer<typeof ingestionResponseSchema>;
export type SearchResponse = z.infer<typeof searchResponseSchema>;
export type StatusResponse = z.infer<typeof statusResponseSchema>;
