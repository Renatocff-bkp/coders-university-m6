// Porta do cache em duas camadas (spec 006). Neutra: não importa Nest, Redis
// nem Drizzle. A implementação é a `LayeredCache`; os testes usam camadas em
// memória.
import type { CacheNamespace } from './cache-namespaces.js';

export type CacheLayerName = 'l1' | 'l2';
export type CacheSource = CacheLayerName | 'origin';

/** Partes da chave (serializáveis em JSON); a porta calcula o hash. */
export type CacheKeyParts = readonly unknown[];

export interface CacheHit<T> {
  value: T;
  layer: CacheLayerName;
}

export interface CacheResult<T> {
  value: T;
  source: CacheSource;
}

export interface CacheReadOptions<T> {
  /**
   * Confere o formato do valor lido. Inválido conta como miss e o valor é
   * apagado das duas camadas (RF7).
   */
  validate?: (value: unknown) => value is T;
}

export interface ClearResult {
  /** `null` quando a L1 não está configurada ou não respondeu. */
  l1Deleted: number | null;
  l2Deleted: number;
}

export interface CacheNamespaceStatus {
  namespace: CacheNamespace;
  /** Entradas não vencidas no Postgres; `null` se a L2 não respondeu. */
  l2Entries: number | null;
  hits: { l1: number; l2: number };
  misses: number;
}

export interface CacheStatus {
  enabled: boolean;
  l1: { configured: boolean; reachable: boolean };
  l2: { reachable: boolean };
  namespaces: CacheNamespaceStatus[];
  /** Início da contagem de hits/misses desta instância. */
  since: Date;
}

export interface Cache {
  get<T>(
    namespace: CacheNamespace,
    key: CacheKeyParts,
    options?: CacheReadOptions<T>,
  ): Promise<CacheHit<T> | null>;
  set<T>(
    namespace: CacheNamespace,
    key: CacheKeyParts,
    value: T,
  ): Promise<void>;
  /** Read-through: L1 → L2 → `produce` (RF2). Nunca falha por causa do cache. */
  getOrSet<T>(
    namespace: CacheNamespace,
    key: CacheKeyParts,
    produce: () => Promise<T>,
    options?: CacheReadOptions<T>,
  ): Promise<CacheResult<T>>;
  delete(namespace: CacheNamespace, key: CacheKeyParts): Promise<void>;
  clear(namespace?: CacheNamespace): Promise<ClearResult>;
  status(): Promise<CacheStatus>;
}

export const CACHE = Symbol('CACHE');

/** Valor guardado numa camada, com o tempo restante (se a camada souber). */
export interface StoredEntry {
  value: unknown;
  ttlSeconds: number | null;
}

/** Uma camada do cache. Pode lançar: quem trata é a `LayeredCache`. */
export interface CacheLayer {
  readonly name: CacheLayerName;
  get(namespace: string, hash: string): Promise<StoredEntry | null>;
  set(
    namespace: string,
    hash: string,
    value: unknown,
    ttlSeconds: number,
  ): Promise<void>;
  delete(namespace: string, hash: string): Promise<void>;
  /** Apaga o namespace (ou tudo) e devolve quantas entradas saíram. */
  clear(namespace?: string): Promise<number>;
  /** Responde. Nunca lança. */
  ping(): Promise<boolean>;
  /** Entradas não vencidas por namespace (só a L2). */
  count?(): Promise<Record<string, number>>;
}
