import { EMBEDDING_MODELS, ModelRouterEmbeddingModel } from '@mastra/core/llm';

import {
  EmbeddingError,
  type Embedder,
  type EmbeddingErrorCategory,
  type EmbeddingResult,
} from '../knowledge/knowledge-ports.js';
import { maskSecrets } from '../security/mask-secrets.js';
import { PROVIDER_KEY_ENV } from './provider-keys.js';
import type { Provider } from './models.js';

export const DEFAULT_EMBEDDING_MODEL = 'openai/text-embedding-3-small';
/** Textos por chamada ao provedor. */
export const EMBEDDING_BATCH_SIZE = 100;
/** Tempo máximo de uma chamada (um lote). */
export const EMBEDDING_TIMEOUT_MS = 60_000;

/** O que o embedder precisa do model router (trocado nos testes). */
export interface EmbeddingModelLike {
  doEmbed(args: { values: string[]; abortSignal?: AbortSignal }): PromiseLike<{
    embeddings: number[][];
    usage?: { tokens?: number };
  }>;
}

export interface MastraEmbedderOptions {
  model?: string;
  env?: Record<string, string | undefined>;
  /** Fábrica do modelo; padrão: `ModelRouterEmbeddingModel` da Mastra. */
  createModel?: (model: string) => EmbeddingModelLike;
}

/**
 * Embeddings pelo model router da Mastra (spec 005, I1). A chave é lida do
 * ambiente a cada chamada, como nos modelos de texto: sem ela, a API sobe e a
 * ingestão responde que falta a chave.
 */
export class MastraEmbedder implements Embedder {
  readonly model: string;
  readonly dimensions: number;
  private readonly provider: Provider;
  private readonly env: Record<string, string | undefined>;
  private readonly createModel: (model: string) => EmbeddingModelLike;

  constructor(options: MastraEmbedderOptions = {}) {
    this.env = options.env ?? process.env;
    this.model = options.model ?? DEFAULT_EMBEDDING_MODEL;
    const info = EMBEDDING_MODELS.find(
      (item) => `${item.provider}/${item.id}` === this.model,
    );
    const provider = this.model.split('/')[0];
    if (!info || !(provider in PROVIDER_KEY_ENV)) {
      throw new Error(
        `KNOWLEDGE_EMBEDDING_MODEL não suportado: ${this.model} (use ${DEFAULT_EMBEDDING_MODEL}).`,
      );
    }
    this.provider = provider as Provider;
    this.dimensions = info.dimensions;
    this.createModel =
      options.createModel ??
      ((model) =>
        new ModelRouterEmbeddingModel(model) as unknown as EmbeddingModelLike);
  }

  configured(): boolean {
    const value = this.env[PROVIDER_KEY_ENV[this.provider]];
    return typeof value === 'string' && value.trim().length > 0;
  }

  async embed(texts: string[], signal?: AbortSignal): Promise<EmbeddingResult> {
    if (texts.length === 0) {
      return { vectors: [], tokens: 0 };
    }
    if (!this.configured()) {
      throw new EmbeddingError(
        'missing_key',
        `${PROVIDER_KEY_ENV[this.provider]} ausente`,
      );
    }
    const model = this.createModel(this.model);
    const vectors: number[][] = [];
    let tokens = 0;
    for (let start = 0; start < texts.length; start += EMBEDDING_BATCH_SIZE) {
      const batch = texts.slice(start, start + EMBEDDING_BATCH_SIZE);
      const timeout = AbortSignal.timeout(EMBEDDING_TIMEOUT_MS);
      const abortSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        const result = await model.doEmbed({ values: batch, abortSignal });
        if (result.embeddings.length !== batch.length) {
          throw new Error('O provedor devolveu uma quantidade inesperada.');
        }
        for (const vector of result.embeddings) {
          if (vector.length !== this.dimensions) {
            throw new Error(
              `Dimensão inesperada: ${vector.length} (esperado ${this.dimensions}).`,
            );
          }
          vectors.push(vector);
        }
        tokens += result.usage?.tokens ?? 0;
      } catch (error) {
        if (signal?.aborted) {
          throw error;
        }
        throw toEmbeddingError(error, abortSignal);
      }
    }
    return { vectors, tokens };
  }
}

/** Classifica o erro do provedor de embeddings (mesmos sinais de I8 da 002). */
export function toEmbeddingError(
  error: unknown,
  signal?: AbortSignal,
): EmbeddingError {
  if (error instanceof EmbeddingError) {
    return error;
  }
  return new EmbeddingError(
    classify(error, signal),
    maskSecrets(error instanceof Error ? error.message : String(error)),
  );
}

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

function classify(
  error: unknown,
  signal?: AbortSignal,
): EmbeddingErrorCategory {
  if (signal?.aborted) {
    return 'timeout';
  }
  let current: unknown = error;
  for (let depth = 0; depth < 5; depth++) {
    if (typeof current !== 'object' || current === null) {
      break;
    }
    const item = current as Record<string, unknown>;
    if (item.name === 'AbortError' || item.name === 'TimeoutError') {
      return 'timeout';
    }
    const status =
      typeof item.statusCode === 'number'
        ? item.statusCode
        : typeof item.status === 'number'
          ? item.status
          : undefined;
    if (status === 401 || status === 403) return 'auth';
    if (status === 429) return 'rate_limit';
    if (status !== undefined && status >= 500) return 'unavailable';
    if (typeof item.code === 'string' && NETWORK_CODES.has(item.code)) {
      return 'unavailable';
    }
    current = item.cause;
  }
  return 'unknown';
}
