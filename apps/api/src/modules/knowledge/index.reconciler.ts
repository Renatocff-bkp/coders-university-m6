import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';

import {
  VECTOR_STORE,
  VectorStoreError,
  type VectorStore,
} from '../../shared/knowledge/knowledge-ports.js';
import { maskSecrets } from '../../shared/security/mask-secrets.js';
import { KNOWLEDGE_CONFIG, type KnowledgeConfig } from './knowledge.config.js';
import { ReindexInProgressError } from './knowledge.errors.js';
import {
  KnowledgeRepository,
  type CollectionRef,
} from './knowledge.repository.js';

/** Vetores por lote ao reenviar do Postgres para o índice. */
export const REINDEX_BATCH_SIZE = 100;
const NAMESPACE_PREFIX = 'kc_';

export interface IndexComparison {
  chunks: number;
  vectors: number;
  /** Coleções cujo namespace não tem o mesmo número de vetores. */
  diverging: { collection: CollectionRef; expected: number; actual: number }[];
  /** Namespaces nossos sem coleção (sobraram de exclusões). */
  orphanNamespaces: string[];
}

export interface ReconcileSummary {
  collections: number;
  vectors: number;
  orphanNamespaces: number;
}

/**
 * Mantém o Pinecone igual ao Postgres (D3, RF16/RF17, I12). Reenvia os vetores
 * guardados em `knowledge_chunks.embedding`, sem gerar embeddings de novo.
 */
@Injectable()
export class IndexReconciler implements OnApplicationBootstrap {
  private readonly logger = new Logger(IndexReconciler.name);
  private running = false;

  constructor(
    private readonly repository: KnowledgeRepository,
    @Inject(VECTOR_STORE) private readonly store: VectorStore,
    @Inject(KNOWLEDGE_CONFIG) private readonly config: KnowledgeConfig,
  ) {}

  /** No boot, em segundo plano: Pinecone fora do ar não impede a API de subir. */
  onApplicationBootstrap(): void {
    if (!this.config.timersEnabled) {
      return;
    }
    void this.reconcile().catch((error: unknown) => {
      this.logger.warn({
        msg: 'knowledge.reconcile_skipped',
        error: maskSecrets(
          error instanceof VectorStoreError ? error.detail : String(error),
        ),
      });
    });
  }

  isRunning(): boolean {
    return this.running;
  }

  async compare(): Promise<IndexComparison> {
    const [collections, expected, actual] = await Promise.all([
      this.repository.allCollectionRefs(),
      this.repository.readyChunkCounts(),
      this.store.namespaceCounts(),
    ]);
    const known = new Set(
      collections.map((collection) => collection.namespace),
    );
    const diverging = collections
      .map((collection) => ({
        collection,
        expected: expected.get(collection.id) ?? 0,
        actual: actual[collection.namespace] ?? 0,
      }))
      .filter((item) => item.expected !== item.actual);
    const orphanNamespaces = Object.entries(actual)
      .filter(
        ([name, total]) =>
          name.startsWith(NAMESPACE_PREFIX) && !known.has(name) && total > 0,
      )
      .map(([name]) => name);
    return {
      chunks: [...expected.values()].reduce((sum, value) => sum + value, 0),
      vectors: Object.entries(actual)
        .filter(([name]) => name.startsWith(NAMESPACE_PREFIX))
        .reduce((sum, [, value]) => sum + value, 0),
      diverging,
      orphanNamespaces,
    };
  }

  /** Dispara a reconciliação sem esperar (POST /knowledge/reindex → 202). */
  start(): void {
    if (this.running) {
      throw new ReindexInProgressError();
    }
    void this.reconcile().catch((error: unknown) => {
      this.logger.warn({
        msg: 'knowledge.reindex_failed',
        error: maskSecrets(
          error instanceof VectorStoreError ? error.detail : String(error),
        ),
      });
    });
  }

  async reconcile(): Promise<ReconcileSummary> {
    if (this.running) {
      throw new ReindexInProgressError();
    }
    this.running = true;
    try {
      await this.store.ensureIndex();
      const comparison = await this.compare();
      let vectors = 0;
      for (const { collection } of comparison.diverging) {
        await this.store.deleteNamespace(collection.namespace);
        vectors += await this.reupload(collection);
      }
      for (const namespace of comparison.orphanNamespaces) {
        await this.store.deleteNamespace(namespace);
      }
      const summary = {
        collections: comparison.diverging.length,
        vectors,
        orphanNamespaces: comparison.orphanNamespaces.length,
      };
      if (summary.collections > 0 || summary.orphanNamespaces > 0) {
        this.logger.log({ msg: 'knowledge.reindexed', ...summary });
      }
      return summary;
    } finally {
      this.running = false;
    }
  }

  private async reupload(collection: CollectionRef): Promise<number> {
    let afterId: string | null = null;
    let total = 0;
    for (;;) {
      const batch = await this.repository.readyChunksForReindex(
        collection.id,
        afterId,
        REINDEX_BATCH_SIZE,
      );
      if (batch.length === 0) {
        return total;
      }
      await this.store.upsert(
        collection.namespace,
        batch.map((chunk) => ({
          id: chunk.id,
          values: chunk.embedding,
          metadata: {
            documentId: chunk.documentId,
            collectionId: collection.id,
            chunkIndex: chunk.chunkIndex,
            title: chunk.title,
          },
        })),
      );
      total += batch.length;
      afterId = batch[batch.length - 1].id;
    }
  }
}
