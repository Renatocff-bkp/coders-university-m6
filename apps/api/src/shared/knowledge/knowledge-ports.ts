// Portas da base de conhecimento (spec 005). Neutras: não importam Nest, Mastra
// nem o cliente do Pinecone. As implementações ficam em `shared/mastra`
// (embeddings) e `shared/vector-store` (Pinecone); os testes usam fakes.

/** Gera embeddings. Implementação real: `MastraEmbedder` (OpenAI). */
export interface Embedder {
  /** `provider/model`, gravado em cada trecho. */
  readonly model: string;
  readonly dimensions: number;
  /** A chave do provedor está configurada (sem expor o valor). */
  configured(): boolean;
  embed(texts: string[], signal?: AbortSignal): Promise<EmbeddingResult>;
}

export interface EmbeddingResult {
  vectors: number[][];
  tokens: number;
}

export const EMBEDDER = Symbol('EMBEDDER');

export const EMBEDDING_ERROR_CATEGORIES = [
  'missing_key',
  'auth',
  'rate_limit',
  'unavailable',
  'timeout',
  'unknown',
] as const;
export type EmbeddingErrorCategory =
  (typeof EMBEDDING_ERROR_CATEGORIES)[number];

/** Falha classificada do provedor de embeddings; `detail` vai só para o log. */
export class EmbeddingError extends Error {
  override name = 'EmbeddingError';

  constructor(
    readonly category: EmbeddingErrorCategory,
    readonly detail: string,
  ) {
    super(`Falha ao gerar embeddings (${category})`);
  }
}

export interface VectorRecord {
  id: string;
  values: number[];
  metadata: Record<string, string | number>;
}

export interface VectorMatch {
  id: string;
  score: number;
}

/** Índice vetorial. Implementação real: `PineconeVectorStore`. */
export interface VectorStore {
  /** Garante que o índice existe e está pronto (idempotente). */
  ensureIndex(signal?: AbortSignal): Promise<void>;
  /** O serviço responde. Nunca lança. */
  ping(): Promise<boolean>;
  upsert(namespace: string, records: VectorRecord[]): Promise<void>;
  query(
    namespace: string,
    vector: number[],
    topK: number,
    signal?: AbortSignal,
  ): Promise<VectorMatch[]>;
  deleteIds(namespace: string, ids: string[]): Promise<void>;
  deleteNamespace(namespace: string): Promise<void>;
  /** Vetores por namespace (namespaces vazios podem não aparecer). */
  namespaceCounts(): Promise<Record<string, number>>;
}

export const VECTOR_STORE = Symbol('VECTOR_STORE');

/** O índice não respondeu ou recusou a operação; `detail` vai só para o log. */
export class VectorStoreError extends Error {
  override name = 'VectorStoreError';

  constructor(readonly detail: string) {
    super('O índice vetorial não está disponível.');
  }
}

/** Trecho encontrado numa busca. */
export interface KnowledgeHit {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  collectionId: string;
  collectionName: string;
  chunkIndex: number;
  content: string;
  score: number;
}

/**
 * Porta entregue à tool `knowledge_search` numa Run (spec 005, I3): presa às
 * coleções da versão. O modelo só passa a consulta.
 */
export interface KnowledgeSearch {
  search(
    query: string,
    topK: number | undefined,
    signal?: AbortSignal,
  ): Promise<KnowledgeHit[]>;
}

/** Erro com mensagem segura para devolver ao modelo. */
export class KnowledgeSearchError extends Error {
  override name = 'KnowledgeSearchError';
}
