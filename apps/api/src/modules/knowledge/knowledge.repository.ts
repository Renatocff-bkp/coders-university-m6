import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  lt,
  sql,
  type SQL,
} from 'drizzle-orm';

import {
  DATABASE,
  type Database,
} from '../../shared/database/database.module.js';
import {
  agentVersions,
  knowledgeChunks,
  knowledgeCollections,
  knowledgeDocuments,
  type KnowledgeDocumentRow,
} from '../../shared/database/schema.js';
import {
  CollectionNameTakenError,
  DocumentProcessingError,
  DuplicateContentError,
} from './knowledge.errors.js';
import { PREVIEW_CHUNKS } from './knowledge.rules.js';
import type {
  ChunkPreview,
  ChunkRecord,
  CollectionPatch,
  DocumentListQuery,
  DocumentSourceType,
  KnowledgeCollection,
  KnowledgeDocument,
  KnowledgeDocumentDetail,
  Page,
} from './knowledge.types.js';

const UNIQUE_VIOLATION = '23505';
const NAME_UNIQUE = 'knowledge_collections_name_unique';
const HASH_UNIQUE = 'knowledge_documents_collection_id_content_hash_unique';
/** Linhas por INSERT de trechos (cada uma leva um vetor de 1536 floats). */
const CHUNK_INSERT_BATCH = 100;

export interface CollectionRef {
  id: string;
  name: string;
  namespace: string;
}

export interface NewDocument {
  collectionId: string;
  title: string;
  sourceType: DocumentSourceType;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number;
  contentHash?: string;
}

export interface ProcessingDocument {
  id: string;
  title: string;
  collectionId: string;
  namespace: string;
}

export interface ChunkHitRow {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  collectionId: string;
  collectionName: string;
  chunkIndex: number;
  content: string;
}

export interface ReindexChunk {
  id: string;
  embedding: number[];
  documentId: string;
  chunkIndex: number;
  title: string;
}

/**
 * Persistência da base de conhecimento. O Postgres é a fonte da verdade
 * (D3): trechos guardam o vetor para reindexar o Pinecone sem custo.
 */
@Injectable()
export class KnowledgeRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  // ---------------------------------------------------------------- coleções

  async createCollection(input: {
    id: string;
    name: string;
    description: string;
    namespace: string;
  }): Promise<string> {
    try {
      const [row] = await this.db
        .insert(knowledgeCollections)
        .values(input)
        .returning({ id: knowledgeCollections.id });
      return row.id;
    } catch (error) {
      if (isUniqueViolation(error, NAME_UNIQUE)) {
        throw new CollectionNameTakenError();
      }
      throw error;
    }
  }

  async updateCollection(id: string, patch: CollectionPatch): Promise<boolean> {
    try {
      const rows = await this.db
        .update(knowledgeCollections)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(knowledgeCollections.id, id))
        .returning({ id: knowledgeCollections.id });
      return rows.length > 0;
    } catch (error) {
      if (isUniqueViolation(error, NAME_UNIQUE)) {
        throw new CollectionNameTakenError();
      }
      throw error;
    }
  }

  /** Apaga a coleção (documentos e trechos em cascata) e devolve o namespace. */
  async deleteCollection(id: string): Promise<string | null> {
    const [row] = await this.db
      .delete(knowledgeCollections)
      .where(eq(knowledgeCollections.id, id))
      .returning({ namespace: knowledgeCollections.namespace });
    return row?.namespace ?? null;
  }

  async listCollections(): Promise<KnowledgeCollection[]> {
    return this.selectCollections();
  }

  async findCollection(id: string): Promise<KnowledgeCollection | null> {
    const [row] = await this.selectCollections(eq(knowledgeCollections.id, id));
    return row ?? null;
  }

  async findCollectionsByIds(ids: readonly string[]): Promise<CollectionRef[]> {
    if (ids.length === 0) {
      return [];
    }
    return this.db
      .select({
        id: knowledgeCollections.id,
        name: knowledgeCollections.name,
        namespace: knowledgeCollections.namespace,
      })
      .from(knowledgeCollections)
      .where(inArray(knowledgeCollections.id, [...ids]))
      .orderBy(asc(knowledgeCollections.name));
  }

  async allCollectionRefs(): Promise<CollectionRef[]> {
    return this.db
      .select({
        id: knowledgeCollections.id,
        name: knowledgeCollections.name,
        namespace: knowledgeCollections.namespace,
      })
      .from(knowledgeCollections);
  }

  /**
   * Versões (e agentes) que referenciam a coleção. Leitura cruzada
   * documentada de `agent_versions` (I4): só leitura, pelo índice GIN.
   */
  async collectionUsage(
    collectionId: string,
  ): Promise<{ versions: number; agents: number }> {
    const [row] = await this.db
      .select({
        versions: count(),
        agents: sql<number>`count(distinct ${agentVersions.agentId})::int`,
      })
      .from(agentVersions)
      .where(
        sql`${agentVersions.knowledgeCollectionIds} @> ARRAY[${collectionId}]::uuid[]`,
      );
    return { versions: row?.versions ?? 0, agents: row?.agents ?? 0 };
  }

  private async selectCollections(where?: SQL): Promise<KnowledgeCollection[]> {
    const stats = this.db
      .select({
        collectionId: knowledgeDocuments.collectionId,
        pending:
          sql<number>`count(*) FILTER (WHERE ${knowledgeDocuments.status} = 'pending')::int`.as(
            'pending',
          ),
        processing:
          sql<number>`count(*) FILTER (WHERE ${knowledgeDocuments.status} = 'processing')::int`.as(
            'processing',
          ),
        ready:
          sql<number>`count(*) FILTER (WHERE ${knowledgeDocuments.status} = 'ready')::int`.as(
            'ready',
          ),
        failed:
          sql<number>`count(*) FILTER (WHERE ${knowledgeDocuments.status} = 'failed')::int`.as(
            'failed',
          ),
        total: sql<number>`count(*)::int`.as('total'),
        chunks:
          sql<number>`coalesce(sum(${knowledgeDocuments.chunkCount}) FILTER (WHERE ${knowledgeDocuments.status} = 'ready'), 0)::int`.as(
            'chunks',
          ),
        lastIngestedAt:
          sql<Date | null>`max(${knowledgeDocuments.processedAt})`.as(
            'last_ingested_at',
          ),
      })
      .from(knowledgeDocuments)
      .groupBy(knowledgeDocuments.collectionId)
      .as('stats');

    const rows = await this.db
      .select({
        collection: knowledgeCollections,
        pending: stats.pending,
        processing: stats.processing,
        ready: stats.ready,
        failed: stats.failed,
        total: stats.total,
        chunks: stats.chunks,
        lastIngestedAt: stats.lastIngestedAt,
      })
      .from(knowledgeCollections)
      .leftJoin(stats, eq(stats.collectionId, knowledgeCollections.id))
      .where(where)
      .orderBy(asc(sql`lower(${knowledgeCollections.name})`));

    return rows.map((row) => ({
      id: row.collection.id,
      name: row.collection.name,
      description: row.collection.description,
      namespace: row.collection.namespace,
      createdAt: row.collection.createdAt,
      updatedAt: row.collection.updatedAt,
      documents: {
        pending: row.pending ?? 0,
        processing: row.processing ?? 0,
        ready: row.ready ?? 0,
        failed: row.failed ?? 0,
        total: row.total ?? 0,
      },
      chunkCount: row.chunks ?? 0,
      lastIngestedAt: toDate(row.lastIngestedAt),
    }));
  }

  // -------------------------------------------------------------- documentos

  /** Grava o documento `pending`; hash repetido na coleção → duplicata. */
  async insertDocument(input: NewDocument): Promise<KnowledgeDocument> {
    try {
      const [row] = await this.db
        .insert(knowledgeDocuments)
        .values({ ...input, contentHash: input.contentHash ?? null })
        .returning();
      return toDocument(row);
    } catch (error) {
      if (input.contentHash && isUniqueViolation(error, HASH_UNIQUE)) {
        const existing = await this.findDocumentIdByHash(
          input.collectionId,
          input.contentHash,
        );
        throw new DuplicateContentError(existing ?? '');
      }
      throw error;
    }
  }

  async findDocumentIdByHash(
    collectionId: string,
    hash: string,
  ): Promise<string | null> {
    const [row] = await this.db
      .select({ id: knowledgeDocuments.id })
      .from(knowledgeDocuments)
      .where(
        and(
          eq(knowledgeDocuments.collectionId, collectionId),
          eq(knowledgeDocuments.contentHash, hash),
        ),
      );
    return row?.id ?? null;
  }

  async listDocuments(
    collectionId: string,
    query: DocumentListQuery,
  ): Promise<Page<KnowledgeDocument>> {
    const filters = [eq(knowledgeDocuments.collectionId, collectionId)];
    if (query.status) {
      filters.push(eq(knowledgeDocuments.status, query.status));
    }
    if (query.search) {
      filters.push(
        ilike(knowledgeDocuments.title, `%${escapeLike(query.search)}%`),
      );
    }
    const where = and(...filters);
    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select()
        .from(knowledgeDocuments)
        .where(where)
        .orderBy(
          desc(knowledgeDocuments.createdAt),
          desc(knowledgeDocuments.id),
        )
        .limit(query.limit)
        .offset(query.offset),
      this.db.select({ total: count() }).from(knowledgeDocuments).where(where),
    ]);
    return {
      items: rows.map(toDocument),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async findDocument(id: string): Promise<KnowledgeDocumentDetail | null> {
    const [row] = await this.db
      .select({
        document: knowledgeDocuments,
        collectionName: knowledgeCollections.name,
      })
      .from(knowledgeDocuments)
      .innerJoin(
        knowledgeCollections,
        eq(knowledgeCollections.id, knowledgeDocuments.collectionId),
      )
      .where(eq(knowledgeDocuments.id, id));
    if (!row) {
      return null;
    }
    const preview: ChunkPreview[] = await this.db
      .select({
        chunkIndex: knowledgeChunks.chunkIndex,
        content: knowledgeChunks.content,
      })
      .from(knowledgeChunks)
      .where(eq(knowledgeChunks.documentId, id))
      .orderBy(asc(knowledgeChunks.chunkIndex))
      .limit(PREVIEW_CHUNKS);
    return {
      ...toDocument(row.document),
      collectionName: row.collectionName,
      preview: row.document.status === 'ready' ? preview : [],
    };
  }

  /**
   * Apaga o documento (trechos em cascata) e devolve o namespace e os ids dos
   * vetores. Em processamento, recusa (RF14).
   */
  async deleteDocument(
    id: string,
  ): Promise<{ namespace: string; chunkIds: string[] } | null> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          status: knowledgeDocuments.status,
          namespace: knowledgeCollections.namespace,
        })
        .from(knowledgeDocuments)
        .innerJoin(
          knowledgeCollections,
          eq(knowledgeCollections.id, knowledgeDocuments.collectionId),
        )
        .where(eq(knowledgeDocuments.id, id))
        .for('update', { of: knowledgeDocuments });
      if (!row) {
        return null;
      }
      if (row.status === 'processing') {
        throw new DocumentProcessingError();
      }
      const chunks = await tx
        .select({ id: knowledgeChunks.id })
        .from(knowledgeChunks)
        .where(eq(knowledgeChunks.documentId, id));
      await tx.delete(knowledgeDocuments).where(eq(knowledgeDocuments.id, id));
      return {
        namespace: row.namespace,
        chunkIds: chunks.map((chunk) => chunk.id),
      };
    });
  }

  // ---------------------------------------------------------- processamento

  /** `pending → processing`, condicional ao status (RF9). */
  async startProcessing(id: string): Promise<ProcessingDocument | null> {
    const [row] = await this.db
      .update(knowledgeDocuments)
      .set({ status: 'processing', updatedAt: new Date() })
      .where(
        and(
          eq(knowledgeDocuments.id, id),
          eq(knowledgeDocuments.status, 'pending'),
        ),
      )
      .returning({
        id: knowledgeDocuments.id,
        title: knowledgeDocuments.title,
        collectionId: knowledgeDocuments.collectionId,
      });
    if (!row) {
      return null;
    }
    const [collection] = await this.db
      .select({ namespace: knowledgeCollections.namespace })
      .from(knowledgeCollections)
      .where(eq(knowledgeCollections.id, row.collectionId));
    return collection ? { ...row, namespace: collection.namespace } : null;
  }

  /**
   * Grava o hash do conteúdo extraído; outro documento da coleção com o mesmo
   * hash → `DuplicateContentError` (I7/I8).
   */
  async setContentHash(
    id: string,
    collectionId: string,
    hash: string,
  ): Promise<void> {
    try {
      await this.db
        .update(knowledgeDocuments)
        .set({ contentHash: hash, updatedAt: new Date() })
        .where(eq(knowledgeDocuments.id, id));
    } catch (error) {
      if (isUniqueViolation(error, HASH_UNIQUE)) {
        const existing = await this.findDocumentIdByHash(collectionId, hash);
        throw new DuplicateContentError(existing ?? '');
      }
      throw error;
    }
  }

  /** Grava os trechos de um documento ainda `processing` (contam só no `ready`). */
  async insertChunks(
    documentId: string,
    chunks: readonly ChunkRecord[],
    embeddingModel: string,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(knowledgeChunks)
        .where(eq(knowledgeChunks.documentId, documentId));
      for (let start = 0; start < chunks.length; start += CHUNK_INSERT_BATCH) {
        await tx.insert(knowledgeChunks).values(
          chunks.slice(start, start + CHUNK_INSERT_BATCH).map((chunk) => ({
            id: chunk.id,
            documentId,
            chunkIndex: chunk.chunkIndex,
            content: chunk.content,
            embedding: chunk.embedding,
            embeddingModel,
          })),
        );
      }
    });
  }

  async deleteChunks(documentId: string): Promise<void> {
    await this.db
      .delete(knowledgeChunks)
      .where(eq(knowledgeChunks.documentId, documentId));
  }

  /** `processing → ready`. Falso se o documento sumiu ou mudou de status. */
  async markReady(
    id: string,
    stats: { charCount: number; chunkCount: number; embeddingTokens: number },
  ): Promise<boolean> {
    const now = new Date();
    const rows = await this.db
      .update(knowledgeDocuments)
      .set({
        status: 'ready',
        error: null,
        ...stats,
        processedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(knowledgeDocuments.id, id),
          eq(knowledgeDocuments.status, 'processing'),
        ),
      )
      .returning({ id: knowledgeDocuments.id });
    return rows.length > 0;
  }

  /** `pending|processing → failed` com mensagem segura. */
  async markFailed(id: string, error: string): Promise<void> {
    const now = new Date();
    await this.db
      .update(knowledgeDocuments)
      .set({ status: 'failed', error, processedAt: now, updatedAt: now })
      .where(
        and(
          eq(knowledgeDocuments.id, id),
          inArray(knowledgeDocuments.status, ['pending', 'processing']),
        ),
      );
  }

  /** Pulso dos documentos que esta instância tem em mãos (I6). */
  async touch(ids: readonly string[], now: Date): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    await this.db
      .update(knowledgeDocuments)
      .set({ updatedAt: now })
      .where(
        and(
          inArray(knowledgeDocuments.id, [...ids]),
          inArray(knowledgeDocuments.status, ['pending', 'processing']),
        ),
      );
  }

  /** Encerra os documentos em andamento sem pulso (RF10). */
  async failStale(
    staleBefore: Date,
    error: string,
    now: Date,
  ): Promise<string[]> {
    const rows = await this.db
      .update(knowledgeDocuments)
      .set({ status: 'failed', error, processedAt: now, updatedAt: now })
      .where(
        and(
          inArray(knowledgeDocuments.status, ['pending', 'processing']),
          lt(knowledgeDocuments.updatedAt, staleBefore),
        ),
      )
      .returning({ id: knowledgeDocuments.id });
    return rows.map((row) => row.id);
  }

  // ------------------------------------------------------------------ busca

  /** Detalhes dos trechos encontrados, só de documentos prontos. */
  async chunkHits(ids: readonly string[]): Promise<ChunkHitRow[]> {
    if (ids.length === 0) {
      return [];
    }
    return this.db
      .select({
        chunkId: knowledgeChunks.id,
        documentId: knowledgeDocuments.id,
        documentTitle: knowledgeDocuments.title,
        collectionId: knowledgeCollections.id,
        collectionName: knowledgeCollections.name,
        chunkIndex: knowledgeChunks.chunkIndex,
        content: knowledgeChunks.content,
      })
      .from(knowledgeChunks)
      .innerJoin(
        knowledgeDocuments,
        eq(knowledgeDocuments.id, knowledgeChunks.documentId),
      )
      .innerJoin(
        knowledgeCollections,
        eq(knowledgeCollections.id, knowledgeDocuments.collectionId),
      )
      .where(
        and(
          inArray(knowledgeChunks.id, [...ids]),
          eq(knowledgeDocuments.status, 'ready'),
        ),
      );
  }

  // ----------------------------------------------------------- reindexação

  /** Trechos de documentos prontos por coleção (o que o índice deve ter). */
  async readyChunkCounts(): Promise<Map<string, number>> {
    const rows = await this.db
      .select({
        collectionId: knowledgeDocuments.collectionId,
        total: count(knowledgeChunks.id),
      })
      .from(knowledgeChunks)
      .innerJoin(
        knowledgeDocuments,
        eq(knowledgeDocuments.id, knowledgeChunks.documentId),
      )
      .where(eq(knowledgeDocuments.status, 'ready'))
      .groupBy(knowledgeDocuments.collectionId);
    return new Map(rows.map((row) => [row.collectionId, row.total]));
  }

  /** Um lote de trechos prontos da coleção, em ordem de id (keyset). */
  async readyChunksForReindex(
    collectionId: string,
    afterId: string | null,
    limit: number,
  ): Promise<ReindexChunk[]> {
    const filters = [
      eq(knowledgeDocuments.collectionId, collectionId),
      eq(knowledgeDocuments.status, 'ready'),
    ];
    if (afterId) {
      filters.push(gt(knowledgeChunks.id, afterId));
    }
    return this.db
      .select({
        id: knowledgeChunks.id,
        embedding: knowledgeChunks.embedding,
        documentId: knowledgeChunks.documentId,
        chunkIndex: knowledgeChunks.chunkIndex,
        title: knowledgeDocuments.title,
      })
      .from(knowledgeChunks)
      .innerJoin(
        knowledgeDocuments,
        eq(knowledgeDocuments.id, knowledgeChunks.documentId),
      )
      .where(and(...filters))
      .orderBy(asc(knowledgeChunks.id))
      .limit(limit);
  }
}

function toDocument(row: KnowledgeDocumentRow): KnowledgeDocument {
  return {
    id: row.id,
    collectionId: row.collectionId,
    title: row.title,
    sourceType: row.sourceType,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    status: row.status,
    error: row.error,
    charCount: row.charCount,
    chunkCount: row.chunkCount,
    embeddingTokens: row.embeddingTokens,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    processedAt: row.processedAt,
  };
}

function toDate(value: Date | string | null): Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  return value instanceof Date ? value : new Date(value);
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** O Drizzle embrulha o erro do `pg` em `cause`; percorre a cadeia. */
function isUniqueViolation(error: unknown, constraint: string): boolean {
  let current: unknown = error;
  while (typeof current === 'object' && current !== null) {
    const candidate = current as { code?: unknown; constraint?: unknown };
    if (
      candidate.code === UNIQUE_VIOLATION &&
      candidate.constraint === constraint
    ) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
