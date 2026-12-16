import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  EMBEDDER,
  EmbeddingError,
  KnowledgeSearchError,
  VECTOR_STORE,
  VectorStoreError,
  type Embedder,
  type KnowledgeHit,
  type KnowledgeSearch,
  type VectorStore,
} from '../../shared/knowledge/knowledge-ports.js';
import { normalizeCacheText } from '../../shared/cache/cache-key.js';
import { CACHE, type Cache } from '../../shared/cache/cache-port.js';
import { maskSecrets } from '../../shared/security/mask-secrets.js';
import { checkFile, MIME_TYPES } from './file-signature.js';
import { IndexReconciler } from './index.reconciler.js';
import { IngestionExecutor } from './ingestion.executor.js';
import { KNOWLEDGE_CONFIG, type KnowledgeConfig } from './knowledge.config.js';
import {
  CollectionNotFoundError,
  DocumentNotFoundError,
  EmbeddingKeyMissingError,
  NoFilesError,
  VectorStoreUnavailableError,
} from './knowledge.errors.js';
import {
  KnowledgeRepository,
  type CollectionRef,
} from './knowledge.repository.js';
import {
  contentHash,
  decodeFileName,
  newCollectionIdentity,
  normalizeName,
  normalizeText,
  titleFromFileName,
} from './knowledge.rules.js';
import type {
  CollectionInput,
  CollectionPatch,
  DocumentListQuery,
  IncomingFile,
  IndexStatus,
  IngestionResult,
  KnowledgeCollection,
  KnowledgeDocument,
  KnowledgeDocumentDetail,
  KnowledgeSearchQuery,
  Page,
  RejectedFile,
} from './knowledge.types.js';

/** Mensagens seguras devolvidas ao modelo pela tool (RF19). */
const SEARCH_ERRORS = {
  noCollections: 'Nenhuma coleção de conhecimento disponível para este agente.',
  missingKey:
    'A base de conhecimento não está configurada na API (falta a chave do provedor de embeddings).',
  unavailable:
    'A base de conhecimento está indisponível no momento. Siga sem ela ou tente mais tarde.',
  failed: 'Falha ao consultar a base de conhecimento.',
} as const;

/** Vetor numérico com as dimensões do modelo (valor do cache válido, RF7). */
function isVector(value: unknown, dimensions: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === dimensions &&
    value.every((item) => typeof item === 'number' && Number.isFinite(item))
  );
}

/** Casos de uso da base de conhecimento (spec 005). */
@Injectable()
export class KnowledgeService {
  private readonly logger = new Logger(KnowledgeService.name);

  constructor(
    private readonly repository: KnowledgeRepository,
    private readonly executor: IngestionExecutor,
    private readonly reconciler: IndexReconciler,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
    @Inject(VECTOR_STORE) private readonly store: VectorStore,
    @Inject(KNOWLEDGE_CONFIG) private readonly config: KnowledgeConfig,
    @Inject(CACHE) private readonly cache: Cache,
  ) {}

  get limits(): Pick<
    KnowledgeConfig,
    'maxFileBytes' | 'maxFiles' | 'maxTextChars' | 'searchTopK'
  > {
    const { maxFileBytes, maxFiles, maxTextChars, searchTopK } = this.config;
    return { maxFileBytes, maxFiles, maxTextChars, searchTopK };
  }

  // ---------------------------------------------------------------- coleções

  listCollections(): Promise<KnowledgeCollection[]> {
    return this.repository.listCollections();
  }

  async getCollection(
    id: string,
  ): Promise<
    KnowledgeCollection & { usage: { versions: number; agents: number } }
  > {
    const collection = await this.repository.findCollection(id);
    if (!collection) {
      throw new CollectionNotFoundError();
    }
    return { ...collection, usage: await this.repository.collectionUsage(id) };
  }

  async createCollection(input: CollectionInput): Promise<KnowledgeCollection> {
    const identity = newCollectionIdentity();
    await this.repository.createCollection({
      ...identity,
      name: normalizeName(input.name),
      description: input.description?.trim() ?? '',
    });
    return (await this.repository.findCollection(identity.id))!;
  }

  async updateCollection(
    id: string,
    patch: CollectionPatch,
  ): Promise<KnowledgeCollection> {
    const changes: CollectionPatch = {};
    if (patch.name !== undefined) changes.name = normalizeName(patch.name);
    if (patch.description !== undefined) {
      changes.description = patch.description.trim();
    }
    const updated =
      Object.keys(changes).length === 0
        ? (await this.repository.findCollection(id)) !== null
        : await this.repository.updateCollection(id, changes);
    if (!updated) {
      throw new CollectionNotFoundError();
    }
    return (await this.repository.findCollection(id))!;
  }

  /** Apaga a coleção, seus documentos e o namespace no índice (RF3). */
  async deleteCollection(id: string): Promise<void> {
    const namespace = await this.repository.deleteCollection(id);
    if (namespace === null) {
      throw new CollectionNotFoundError();
    }
    // Índice fora do ar: a reconciliação apaga o namespace órfão depois.
    await this.store
      .deleteNamespace(namespace)
      .catch((error: unknown) =>
        this.warn('knowledge.namespace_delete_failed', error),
      );
  }

  async existingCollectionIds(ids: readonly string[]): Promise<string[]> {
    const found = await this.repository.findCollectionsByIds(ids);
    return found.map((collection) => collection.id);
  }

  // ---------------------------------------------------------------- ingestão

  async ingestText(
    collectionId: string,
    input: { title: string; content: string },
  ): Promise<KnowledgeDocument> {
    await this.requireCollection(collectionId);
    await this.assertReadyToIngest();
    const text = normalizeText(input.content);
    const document = await this.repository.insertDocument({
      collectionId,
      title: input.title.trim(),
      sourceType: 'text',
      fileName: null,
      mimeType: 'text/plain',
      sizeBytes: Buffer.byteLength(text, 'utf8'),
      contentHash: contentHash(text),
    });
    this.executor.enqueue({
      documentId: document.id,
      source: { kind: 'text', text },
    });
    return document;
  }

  /** Aceita os válidos e lista os recusados, com o motivo (RF5/RF6). */
  async ingestFiles(
    collectionId: string,
    files: readonly IncomingFile[],
  ): Promise<IngestionResult> {
    if (files.length === 0) {
      throw new NoFilesError();
    }
    await this.requireCollection(collectionId);
    await this.assertReadyToIngest();
    const documents: KnowledgeDocument[] = [];
    const rejected: RejectedFile[] = [];
    for (const file of files) {
      const fileName = decodeFileName(file.originalName);
      if (file.size > this.config.maxFileBytes) {
        rejected.push({
          fileName,
          reason: 'too_large',
          message: 'O arquivo passa do tamanho máximo permitido.',
        });
        continue;
      }
      const check = checkFile(fileName, file.buffer);
      if (!check.ok) {
        rejected.push({
          fileName,
          reason: check.reason,
          message: check.message,
        });
        continue;
      }
      const document = await this.repository.insertDocument({
        collectionId,
        title: titleFromFileName(fileName),
        sourceType: 'file',
        fileName,
        mimeType: MIME_TYPES[check.format],
        sizeBytes: file.size,
      });
      documents.push(document);
      this.executor.enqueue({
        documentId: document.id,
        source: { kind: 'file', format: check.format, buffer: file.buffer },
      });
    }
    return { documents, rejected };
  }

  // -------------------------------------------------------------- documentos

  async listDocuments(
    collectionId: string,
    query: DocumentListQuery,
  ): Promise<Page<KnowledgeDocument>> {
    await this.requireCollection(collectionId);
    return this.repository.listDocuments(collectionId, query);
  }

  async getDocument(id: string): Promise<KnowledgeDocumentDetail> {
    const document = await this.repository.findDocument(id);
    if (!document) {
      throw new DocumentNotFoundError();
    }
    return document;
  }

  async deleteDocument(id: string): Promise<void> {
    const deleted = await this.repository.deleteDocument(id);
    if (!deleted) {
      throw new DocumentNotFoundError();
    }
    if (deleted.chunkIds.length > 0) {
      // Índice fora do ar: a reconciliação corrige a contagem depois.
      await this.store
        .deleteIds(deleted.namespace, deleted.chunkIds)
        .catch((error: unknown) =>
          this.warn('knowledge.vectors_delete_failed', error),
        );
    }
  }

  // ------------------------------------------------------------------ busca

  /** Busca de teste da web (RF18). */
  async search(query: KnowledgeSearchQuery): Promise<KnowledgeHit[]> {
    const collections = await this.repository.findCollectionsByIds(
      query.collectionIds,
    );
    if (collections.length === 0) {
      return [];
    }
    if (!this.embedder.configured()) {
      throw new EmbeddingKeyMissingError();
    }
    try {
      return await this.searchIn(
        collections,
        query.query,
        query.topK ?? this.config.searchTopK,
      );
    } catch (error) {
      if (error instanceof VectorStoreError) {
        this.warn('knowledge.search_failed', error);
        throw new VectorStoreUnavailableError();
      }
      throw error;
    }
  }

  /**
   * Porta da tool `knowledge_search` presa às coleções da versão (D5, I3).
   * Nunca deixa vazar detalhe técnico para o modelo.
   */
  forVersion(collectionIds: readonly string[]): KnowledgeSearch {
    const ids = [...collectionIds];
    return {
      search: async (query, topK, signal) => {
        const collections =
          ids.length > 0 ? await this.repository.findCollectionsByIds(ids) : [];
        if (collections.length === 0) {
          throw new KnowledgeSearchError(SEARCH_ERRORS.noCollections);
        }
        if (!this.embedder.configured()) {
          throw new KnowledgeSearchError(SEARCH_ERRORS.missingKey);
        }
        try {
          return await this.searchIn(
            collections,
            query,
            Math.min(topK ?? this.config.searchTopK, 10),
            signal,
          );
        } catch (error) {
          if (signal?.aborted) {
            throw error;
          }
          this.warn('knowledge.tool_search_failed', error);
          throw new KnowledgeSearchError(
            error instanceof VectorStoreError || error instanceof EmbeddingError
              ? SEARCH_ERRORS.unavailable
              : SEARCH_ERRORS.failed,
          );
        }
      },
    };
  }

  /**
   * Embedding da consulta pelo cache (spec 006, RF6): mesma consulta
   * normalizada + mesmo modelo = mesmo vetor, sem chamar o provedor. Só o
   * vetor é guardado; o texto da consulta entra apenas no hash da chave.
   */
  private async embedQuery(
    query: string,
    signal?: AbortSignal,
  ): Promise<number[]> {
    const { model, dimensions } = this.embedder;
    const { value } = await this.cache.getOrSet(
      'embedding.query',
      [model, dimensions, normalizeCacheText(query)],
      async () => {
        const {
          vectors: [vector],
        } = await this.embedder.embed([query], signal);
        return vector;
      },
      { validate: (cached) => isVector(cached, dimensions) },
    );
    return value;
  }

  private async searchIn(
    collections: readonly CollectionRef[],
    query: string,
    topK: number,
    signal?: AbortSignal,
  ): Promise<KnowledgeHit[]> {
    const vector = await this.embedQuery(query, signal);
    const matches = (
      await Promise.all(
        collections.map((collection) =>
          this.store.query(collection.namespace, vector, topK, signal),
        ),
      )
    ).flat();
    const scores = new Map(matches.map((match) => [match.id, match.score]));
    const rows = await this.repository.chunkHits([...scores.keys()]);
    return rows
      .map((row) => ({ ...row, score: scores.get(row.chunkId) ?? 0 }))
      .sort((a, b) => b.score - a.score || a.chunkId.localeCompare(b.chunkId))
      .slice(0, topK);
  }

  // ------------------------------------------------------------------ índice

  async status(): Promise<IndexStatus> {
    const reachable = await this.store.ping();
    let indexReady = false;
    let vectors: number | null = null;
    let diverged = false;
    let chunks = 0;
    if (reachable) {
      try {
        await this.store.ensureIndex();
        indexReady = true;
        const comparison = await this.reconciler.compare();
        vectors = comparison.vectors;
        chunks = comparison.chunks;
        diverged =
          comparison.diverging.length > 0 ||
          comparison.orphanNamespaces.length > 0;
      } catch (error) {
        this.warn('knowledge.status_failed', error);
      }
    }
    if (!indexReady) {
      chunks = [...(await this.repository.readyChunkCounts()).values()].reduce(
        (sum, value) => sum + value,
        0,
      );
      diverged = chunks > 0;
    }
    return {
      vectorStore: { reachable, indexReady },
      embedding: {
        configured: this.embedder.configured(),
        model: this.embedder.model,
        dimensions: this.embedder.dimensions,
      },
      chunks,
      vectors,
      diverged,
      reindexing: this.reconciler.isRunning(),
    };
  }

  async reindex(): Promise<void> {
    if (!(await this.store.ping())) {
      throw new VectorStoreUnavailableError();
    }
    this.reconciler.start();
  }

  // ---------------------------------------------------------------- apoio

  private async requireCollection(id: string): Promise<void> {
    const [found] = await this.repository.findCollectionsByIds([id]);
    if (!found) {
      throw new CollectionNotFoundError();
    }
  }

  /** RF11: sem chave ou sem índice, recusa antes de gravar. */
  private async assertReadyToIngest(): Promise<void> {
    if (!this.embedder.configured()) {
      throw new EmbeddingKeyMissingError();
    }
    if (!(await this.store.ping())) {
      throw new VectorStoreUnavailableError();
    }
  }

  private warn(msg: string, error: unknown): void {
    this.logger.warn({
      msg,
      error: maskSecrets(
        error instanceof VectorStoreError || error instanceof EmbeddingError
          ? error.detail
          : String(error),
      ),
    });
  }
}
