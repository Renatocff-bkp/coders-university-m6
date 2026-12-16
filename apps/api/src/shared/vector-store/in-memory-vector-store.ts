import {
  VectorStoreError,
  type VectorMatch,
  type VectorRecord,
  type VectorStore,
} from '../knowledge/knowledge-ports.js';

/**
 * Índice vetorial em memória (cosseno), com a mesma semântica do Pinecone.
 * Usado nos testes; `available = false` simula o serviço fora do ar.
 */
export class InMemoryVectorStore implements VectorStore {
  available = true;
  readonly namespaces = new Map<string, Map<string, number[]>>();

  async ensureIndex(): Promise<void> {
    this.check();
  }

  async ping(): Promise<boolean> {
    return this.available;
  }

  async upsert(namespace: string, records: VectorRecord[]): Promise<void> {
    this.check();
    const items = this.namespaces.get(namespace) ?? new Map<string, number[]>();
    for (const record of records) {
      items.set(record.id, record.values);
    }
    this.namespaces.set(namespace, items);
  }

  async query(
    namespace: string,
    vector: number[],
    topK: number,
  ): Promise<VectorMatch[]> {
    this.check();
    const items = this.namespaces.get(namespace) ?? new Map<string, number[]>();
    const matches = [...items.entries()]
      .map(([id, values]) => ({ id, score: cosine(vector, values) }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      .slice(0, topK);
    return matches;
  }

  async deleteIds(namespace: string, ids: string[]): Promise<void> {
    this.check();
    const items = this.namespaces.get(namespace);
    for (const id of ids) {
      items?.delete(id);
    }
  }

  async deleteNamespace(namespace: string): Promise<void> {
    this.check();
    this.namespaces.delete(namespace);
  }

  async namespaceCounts(): Promise<Record<string, number>> {
    this.check();
    const counts: Record<string, number> = {};
    for (const [name, items] of this.namespaces) {
      counts[name] = items.size;
    }
    return counts;
  }

  /** Apaga tudo (como reiniciar o container do Pinecone Local). */
  clear(): void {
    this.namespaces.clear();
  }

  private check(): void {
    if (!this.available) {
      throw new VectorStoreError('índice em memória indisponível (teste)');
    }
  }
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return normA === 0 || normB === 0 ? 0 : dot / Math.sqrt(normA * normB);
}
