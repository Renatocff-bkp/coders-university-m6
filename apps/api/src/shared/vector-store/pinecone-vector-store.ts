import {
  VectorStoreError,
  type VectorMatch,
  type VectorRecord,
  type VectorStore,
} from '../knowledge/knowledge-ports.js';
import { maskSecrets } from '../security/mask-secrets.js';

/**
 * Versão da API REST do Pinecone. Fixa porque o Pinecone Local
 * (`pinecone-local:v1.0.0.rc0`) só entende esta; o SDK oficial atual usa uma
 * mais nova e o emulador recusa (spec 005, I18). A nuvem também aceita.
 */
export const PINECONE_API_VERSION = '2025-01';
/** Vetores por requisição de upsert (limite de 2 MB do Pinecone). */
export const UPSERT_BATCH_SIZE = 100;
/** Ids por requisição de exclusão (limite do Pinecone: 1000). */
export const DELETE_BATCH_SIZE = 1000;
const REQUEST_TIMEOUT_MS = 15_000;
const READY_TIMEOUT_MS = 60_000;

export interface PineconeConfig {
  apiKey: string;
  /** URL do plano de controle (local: http://localhost:5080). */
  controllerHost: string;
  indexName: string;
  dimension: number;
}

export type FetchLike = (
  url: string,
  init: RequestInit,
) => Promise<Pick<Response, 'ok' | 'status' | 'json' | 'text'>>;

/**
 * Índice vetorial no Pinecone (local ou nuvem) pela API REST, com `fetch`.
 * Métrica cosseno, índice serverless; um namespace por coleção.
 */
export class PineconeVectorStore implements VectorStore {
  private host?: string;

  constructor(
    private readonly config: PineconeConfig,
    private readonly fetchFn: FetchLike = fetch,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  async ensureIndex(signal?: AbortSignal): Promise<void> {
    const name = encodeURIComponent(this.config.indexName);
    let index = await this.control<IndexModel>(`/indexes/${name}`, {
      method: 'GET',
      allow404: true,
      signal,
    });
    if (!index) {
      index = await this.control<IndexModel>('/indexes', {
        method: 'POST',
        body: {
          name: this.config.indexName,
          dimension: this.config.dimension,
          metric: 'cosine',
          spec: { serverless: { cloud: 'aws', region: 'us-east-1' } },
        },
        allow409: true,
        signal,
      });
    }
    const deadline = Date.now() + READY_TIMEOUT_MS;
    while (!index?.status?.ready) {
      if (Date.now() > deadline) {
        throw new VectorStoreError('índice não ficou pronto a tempo');
      }
      await this.sleep(1_000);
      index = await this.control<IndexModel>(`/indexes/${name}`, {
        method: 'GET',
        allow404: true,
        signal,
      });
    }
    if (
      index.dimension !== undefined &&
      index.dimension !== this.config.dimension
    ) {
      throw new VectorStoreError(
        `o índice ${this.config.indexName} tem dimensão ${index.dimension}, esperado ${this.config.dimension}`,
      );
    }
    if (!index.host) {
      throw new VectorStoreError('o índice não informou o host');
    }
    this.host = this.toUrl(index.host);
  }

  async ping(): Promise<boolean> {
    try {
      await this.control('/indexes', { method: 'GET' });
      return true;
    } catch {
      return false;
    }
  }

  async upsert(namespace: string, records: VectorRecord[]): Promise<void> {
    for (let start = 0; start < records.length; start += UPSERT_BATCH_SIZE) {
      await this.data('/vectors/upsert', {
        namespace,
        vectors: records.slice(start, start + UPSERT_BATCH_SIZE),
      });
    }
  }

  async query(
    namespace: string,
    vector: number[],
    topK: number,
    signal?: AbortSignal,
  ): Promise<VectorMatch[]> {
    const body = await this.data<{
      matches?: { id: string; score?: number }[];
    }>(
      '/query',
      { namespace, vector, topK, includeMetadata: false, includeValues: false },
      signal,
    );
    return (body?.matches ?? []).map((match) => ({
      id: match.id,
      score: match.score ?? 0,
    }));
  }

  async deleteIds(namespace: string, ids: string[]): Promise<void> {
    for (let start = 0; start < ids.length; start += DELETE_BATCH_SIZE) {
      await this.data('/vectors/delete', {
        namespace,
        ids: ids.slice(start, start + DELETE_BATCH_SIZE),
      });
    }
  }

  async deleteNamespace(namespace: string): Promise<void> {
    await this.data(
      '/vectors/delete',
      { namespace, deleteAll: true },
      undefined,
      {
        allow404: true,
      },
    );
  }

  async namespaceCounts(): Promise<Record<string, number>> {
    const body = await this.data<{
      namespaces?: Record<string, { vectorCount?: number }>;
    }>('/describe_index_stats', {});
    const counts: Record<string, number> = {};
    for (const [name, value] of Object.entries(body?.namespaces ?? {})) {
      counts[name] = value.vectorCount ?? 0;
    }
    return counts;
  }

  private async data<T>(
    path: string,
    body: unknown,
    signal?: AbortSignal,
    options: { allow404?: boolean } = {},
  ): Promise<T | undefined> {
    if (!this.host) {
      await this.ensureIndex(signal);
    }
    return this.request<T>(`${this.host}${path}`, {
      method: 'POST',
      body,
      signal,
      ...options,
    });
  }

  private control<T>(
    path: string,
    options: RequestOptions,
  ): Promise<T | undefined> {
    return this.request<T>(
      `${this.config.controllerHost.replace(/\/$/, '')}${path}`,
      options,
    );
  }

  private async request<T>(
    url: string,
    { method, body, signal, allow404, allow409 }: RequestOptions,
  ): Promise<T | undefined> {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    let response: Awaited<ReturnType<FetchLike>>;
    try {
      response = await this.fetchFn(url, {
        method,
        headers: {
          'Api-Key': this.config.apiKey,
          'X-Pinecone-API-Version': PINECONE_API_VERSION,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (error) {
      if (signal?.aborted) {
        throw error;
      }
      // O host do índice pode ter mudado (container recriado): redescobre.
      this.host = undefined;
      throw new VectorStoreError(
        maskSecrets(
          `${method} ${url}: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
    }
    if (
      (allow404 && response.status === 404) ||
      (allow409 && response.status === 409)
    ) {
      return undefined;
    }
    if (!response.ok) {
      if (response.status === 404) {
        this.host = undefined;
      }
      const text = await response.text().catch(() => '');
      throw new VectorStoreError(
        maskSecrets(
          `${method} ${url} respondeu ${response.status}: ${text.slice(0, 300)}`,
        ),
      );
    }
    const text = await response.text();
    if (!text) {
      return undefined;
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      return undefined;
    }
  }

  /** O host vem sem protocolo; usa o do plano de controle. */
  private toUrl(host: string): string {
    if (/^https?:\/\//.test(host)) {
      return host.replace(/\/$/, '');
    }
    const protocol = this.config.controllerHost.startsWith('http://')
      ? 'http'
      : 'https';
    return `${protocol}://${host}`;
  }
}

interface RequestOptions {
  method: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  allow404?: boolean;
  allow409?: boolean;
}

interface IndexModel {
  name?: string;
  dimension?: number;
  host?: string;
  status?: { ready?: boolean };
}
