import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  EMBEDDER,
  EmbeddingError,
  VECTOR_STORE,
  VectorStoreError,
  type Embedder,
  type VectorStore,
} from '../../shared/knowledge/knowledge-ports.js';
import { maskSecrets } from '../../shared/security/mask-secrets.js';
import { splitIntoChunks } from './chunker.js';
import { ExtractionError, extractText } from './extractors/extract-text.js';
import { KNOWLEDGE_CONFIG, type KnowledgeConfig } from './knowledge.config.js';
import { DuplicateContentError } from './knowledge.errors.js';
import { KnowledgeRepository } from './knowledge.repository.js';
import {
  contentHash,
  FAILURE_MESSAGES,
  normalizeText,
  type FailureCategory,
} from './knowledge.rules.js';
import type { ChunkRecord, IngestionJob } from './knowledge.types.js';

/** Falha já classificada dentro do pipeline. */
class PipelineFailure extends Error {
  constructor(
    readonly category: FailureCategory,
    detail = '',
  ) {
    super(detail || category);
  }
}

/**
 * Processa um documento (RF9): extrai, normaliza, divide em trechos, gera
 * embeddings, grava os trechos e indexa. Nunca lança: qualquer erro vira
 * `failed` com mensagem segura; o detalhe vai só para o log, sem conteúdo.
 */
@Injectable()
export class IngestionPipeline {
  private readonly logger = new Logger(IngestionPipeline.name);

  constructor(
    private readonly repository: KnowledgeRepository,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
    @Inject(VECTOR_STORE) private readonly store: VectorStore,
    @Inject(KNOWLEDGE_CONFIG) private readonly config: KnowledgeConfig,
  ) {}

  async process(job: IngestionJob, signal: AbortSignal): Promise<void> {
    const document = await this.repository.startProcessing(job.documentId);
    if (!document) {
      return;
    }
    const startedAt = Date.now();
    const format = job.source.kind === 'file' ? job.source.format : 'text';
    let indexed: string[] = [];
    try {
      const raw =
        job.source.kind === 'text'
          ? job.source.text
          : await extractText(
              job.source.format,
              job.source.buffer,
              this.config.maxExtractedChars,
            );
      const text = normalizeText(raw);
      if (!text) {
        throw new PipelineFailure('no_text');
      }
      if (text.length > this.config.maxExtractedChars) {
        throw new PipelineFailure('too_large');
      }
      if (job.source.kind === 'file') {
        await this.repository.setContentHash(
          document.id,
          document.collectionId,
          contentHash(text),
        );
      }
      this.checkAborted(signal);

      const pieces = splitIntoChunks(text, {
        size: this.config.chunkSize,
        overlap: this.config.chunkOverlap,
        markdown: format === 'markdown',
      });
      const { vectors, tokens } = await this.embedder.embed(pieces, signal);
      const chunks: ChunkRecord[] = pieces.map((content, chunkIndex) => ({
        id: randomUUID(),
        chunkIndex,
        content,
        embedding: vectors[chunkIndex],
      }));
      this.checkAborted(signal);

      await this.repository.insertChunks(
        document.id,
        chunks,
        this.embedder.model,
      );
      indexed = chunks.map((chunk) => chunk.id);
      await this.store.upsert(
        document.namespace,
        chunks.map((chunk) => ({
          id: chunk.id,
          values: chunk.embedding,
          metadata: {
            documentId: document.id,
            collectionId: document.collectionId,
            chunkIndex: chunk.chunkIndex,
            title: document.title,
          },
        })),
      );
      const ready = await this.repository.markReady(document.id, {
        charCount: text.length,
        chunkCount: chunks.length,
        embeddingTokens: tokens,
      });
      if (!ready) {
        // Sumiu no meio (coleção excluída): não deixa vetores para trás.
        await this.cleanup(document.namespace, document.id, indexed);
        return;
      }
      this.logger.log({
        msg: 'knowledge.document_ready',
        documentId: document.id,
        collectionId: document.collectionId,
        format,
        chunks: chunks.length,
        tokens,
        durationMs: Date.now() - startedAt,
      });
    } catch (error) {
      const category = signal.aborted ? 'interrupted' : categorize(error);
      await this.cleanup(document.namespace, document.id, indexed);
      await this.repository.markFailed(
        document.id,
        await this.failureMessage(category, error),
      );
      this.logger.warn({
        msg: 'knowledge.document_failed',
        documentId: document.id,
        collectionId: document.collectionId,
        format,
        category,
        durationMs: Date.now() - startedAt,
        detail: maskSecrets(detailOf(error)),
      });
    }
  }

  private checkAborted(signal: AbortSignal): void {
    if (signal.aborted) {
      throw new PipelineFailure('interrupted');
    }
  }

  private async cleanup(
    namespace: string,
    documentId: string,
    vectorIds: string[],
  ): Promise<void> {
    if (vectorIds.length > 0) {
      await this.store.deleteIds(namespace, vectorIds).catch(() => undefined);
    }
    await this.repository.deleteChunks(documentId).catch(() => undefined);
  }

  private async failureMessage(
    category: FailureCategory,
    error: unknown,
  ): Promise<string> {
    if (error instanceof DuplicateContentError && error.existingDocumentId) {
      const existing = await this.repository
        .findDocument(error.existingDocumentId)
        .catch(() => null);
      if (existing) {
        return `${FAILURE_MESSAGES.duplicate} Documento existente: "${existing.title}".`;
      }
    }
    return FAILURE_MESSAGES[category];
  }
}

function categorize(error: unknown): FailureCategory {
  if (error instanceof PipelineFailure) {
    return error.category;
  }
  if (error instanceof DuplicateContentError) {
    return 'duplicate';
  }
  if (error instanceof ExtractionError) {
    return error.category === 'too_large'
      ? 'too_large'
      : error.category === 'timeout'
        ? 'timeout'
        : 'invalid_content';
  }
  if (error instanceof EmbeddingError) {
    switch (error.category) {
      case 'missing_key':
        return 'missing_key';
      case 'auth':
        return 'auth';
      case 'rate_limit':
        return 'rate_limit';
      case 'timeout':
        return 'timeout';
      default:
        return 'provider_unavailable';
    }
  }
  if (error instanceof VectorStoreError) {
    return 'vector_store';
  }
  return 'unknown';
}

function detailOf(error: unknown): string {
  if (error instanceof EmbeddingError || error instanceof VectorStoreError) {
    return error.detail;
  }
  if (error instanceof ExtractionError) {
    return error.detail;
  }
  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : String(error);
}
