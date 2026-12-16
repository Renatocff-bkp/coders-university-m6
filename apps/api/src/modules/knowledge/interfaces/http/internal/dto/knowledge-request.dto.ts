import { z } from '../../../../../agents/interfaces/http/internal/dto/zod.js';
import {
  COLLECTION_DESCRIPTION_MAX,
  COLLECTION_NAME_MAX,
  DOCUMENT_TITLE_MAX,
  DOCUMENTS_PAGE_SIZE,
} from '../../../../knowledge.rules.js';
import { DOCUMENT_STATUSES } from '../../../../knowledge.types.js';
import { KNOWLEDGE_DEFAULTS } from '../../../../knowledge.config.js';

export const idSchema = z.uuid();

export const createCollectionSchema = z
  .object({
    name: z.string().trim().min(1).max(COLLECTION_NAME_MAX),
    description: z.string().trim().max(COLLECTION_DESCRIPTION_MAX).optional(),
  })
  .strict()
  .meta({ id: 'CreateKnowledgeCollection' });

export const updateCollectionSchema = z
  .object({
    name: z.string().trim().min(1).max(COLLECTION_NAME_MAX).optional(),
    description: z.string().trim().max(COLLECTION_DESCRIPTION_MAX).optional(),
  })
  .strict()
  .meta({ id: 'UpdateKnowledgeCollection' });

/**
 * Texto colado (RF4). O limite de caracteres vem do ambiente
 * (KNOWLEDGE_MAX_TEXT_CHARS) e é conferido no controller.
 */
export const pasteTextSchema = z
  .object({
    title: z.string().trim().min(1).max(DOCUMENT_TITLE_MAX),
    content: z.string().trim().min(1),
  })
  .strict()
  .meta({ id: 'PasteKnowledgeText' });

export const documentListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(DOCUMENTS_PAGE_SIZE),
  offset: z.coerce.number().int().min(0).default(0),
  status: z.enum(DOCUMENT_STATUSES).optional(),
  search: z.string().trim().max(200).optional(),
});

export const searchSchema = z
  .object({
    query: z.string().trim().min(1).max(1000),
    collectionIds: z.array(z.uuid()).min(1).max(20),
    topK: z.number().int().min(1).max(20).optional(),
  })
  .strict()
  .meta({ id: 'KnowledgeSearch' });

export { KNOWLEDGE_DEFAULTS };

export type CreateCollectionDto = z.infer<typeof createCollectionSchema>;
export type UpdateCollectionDto = z.infer<typeof updateCollectionSchema>;
export type PasteTextDto = z.infer<typeof pasteTextSchema>;
export type DocumentListQueryDto = z.infer<typeof documentListQuerySchema>;
export type SearchDto = z.infer<typeof searchSchema>;
