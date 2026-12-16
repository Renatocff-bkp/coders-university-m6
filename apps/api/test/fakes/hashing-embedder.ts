// Embedder falso e determinístico para os e2e (spec 005, RNF6): saco de
// palavras com hashing em 1536 dimensões. Textos que dividem palavras ficam
// próximos no cosseno, o bastante para testar a busca sem chamar a OpenAI.
import {
  EmbeddingError,
  type Embedder,
  type EmbeddingResult,
} from '../../src/shared/knowledge/knowledge-ports.js';

export class HashingEmbedder implements Embedder {
  readonly model = 'openai/text-embedding-3-small';
  readonly dimensions = 1536;
  /** Simula a falta de OPENAI_API_KEY. */
  keyConfigured = true;
  /** Textos recebidos (para provar que a reindexação não gera embeddings). */
  readonly calls: string[][] = [];

  configured(): boolean {
    return this.keyConfigured;
  }

  embed(texts: string[]): Promise<EmbeddingResult> {
    if (!this.keyConfigured) {
      return Promise.reject(new EmbeddingError('missing_key', 'sem chave'));
    }
    this.calls.push([...texts]);
    return Promise.resolve({
      vectors: texts.map((text) => this.vector(text)),
      tokens: texts.reduce((sum, text) => sum + words(text).length, 0),
    });
  }

  private vector(text: string): number[] {
    const values = new Array<number>(this.dimensions).fill(0);
    for (const word of words(text)) {
      values[hash(word) % this.dimensions] += 1;
    }
    const norm = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0)) || 1;
    return values.map((v) => v / norm);
  }
}

function words(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 4);
}

function hash(word: string): number {
  let h = 2166136261;
  for (let i = 0; i < word.length; i++) {
    h ^= word.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
