import { Module } from '@nestjs/common';

import {
  EMBEDDER,
  VECTOR_STORE,
  type Embedder,
} from '../knowledge/knowledge-ports.js';
import { MastraModule } from '../mastra/mastra.module.js';
import {
  PineconeVectorStore,
  type PineconeConfig,
} from './pinecone-vector-store.js';

export const DEFAULT_PINECONE_API_KEY = 'pclocal';
export const DEFAULT_PINECONE_CONTROLLER_HOST = 'http://localhost:5080';
export const DEFAULT_PINECONE_INDEX = 'knowledge';

/** Lido no boot: valor inválido derruba a API com mensagem clara. */
export function loadPineconeConfig(
  dimension: number,
  env: Record<string, string | undefined> = process.env,
): PineconeConfig {
  const controllerHost =
    env.PINECONE_CONTROLLER_HOST?.trim() || DEFAULT_PINECONE_CONTROLLER_HOST;
  if (!/^https?:\/\/[^/]+/.test(controllerHost)) {
    throw new Error(
      `PINECONE_CONTROLLER_HOST deve ser uma URL http(s) (recebido: ${controllerHost}).`,
    );
  }
  const indexName =
    env.KNOWLEDGE_PINECONE_INDEX?.trim() || DEFAULT_PINECONE_INDEX;
  if (!/^[a-z0-9-]{1,45}$/.test(indexName)) {
    throw new Error(
      `KNOWLEDGE_PINECONE_INDEX deve ter só letras minúsculas, números e hífens (recebido: ${indexName}).`,
    );
  }
  return {
    apiKey: env.PINECONE_API_KEY?.trim() || DEFAULT_PINECONE_API_KEY,
    controllerHost,
    indexName,
    dimension,
  };
}

/** Índice vetorial da base de conhecimento (spec 005). */
@Module({
  imports: [MastraModule],
  providers: [
    {
      provide: VECTOR_STORE,
      inject: [EMBEDDER],
      useFactory: (embedder: Embedder) =>
        new PineconeVectorStore(loadPineconeConfig(embedder.dimensions)),
    },
  ],
  exports: [VECTOR_STORE, MastraModule],
})
export class VectorStoreModule {}
