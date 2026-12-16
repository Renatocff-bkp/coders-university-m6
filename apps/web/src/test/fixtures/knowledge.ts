// Fixtures da base de conhecimento (spec 005).
import type {
  KnowledgeCollection,
  KnowledgeDocument,
  KnowledgeStatus,
} from '../../features/knowledge/types';
import { BASE_DATE, fixtureId } from './agents';

export const HR_COLLECTION_ID = fixtureId(7001);
export const SUPPORT_COLLECTION_ID = fixtureId(7002);

export function makeDocument(
  overrides: Partial<KnowledgeDocument> = {},
): KnowledgeDocument {
  return {
    id: fixtureId(7100),
    collectionId: HR_COLLECTION_ID,
    title: 'Documento',
    sourceType: 'file',
    fileName: 'documento.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 48_200,
    status: 'ready',
    error: null,
    charCount: 4_210,
    chunkCount: 5,
    embeddingTokens: 980,
    createdAt: BASE_DATE,
    updatedAt: BASE_DATE,
    processedAt: BASE_DATE,
    ...overrides,
  };
}

export function defaultDocuments(): KnowledgeDocument[] {
  return [
    makeDocument({
      id: fixtureId(7101),
      title: 'Política de reembolso',
      fileName: 'politica-reembolso.pdf',
    }),
    makeDocument({
      id: fixtureId(7102),
      title: 'Manual de férias',
      fileName: 'ferias.md',
      mimeType: 'text/markdown',
      sizeBytes: 3_120,
      chunkCount: 3,
      createdAt: '2026-11-30T12:00:00.000Z',
    }),
    makeDocument({
      id: fixtureId(7103),
      title: 'Contrato escaneado',
      fileName: 'contrato.pdf',
      status: 'failed',
      error: 'Nenhum texto encontrado no arquivo.',
      chunkCount: null,
      charCount: null,
      embeddingTokens: null,
      processedAt: null,
      createdAt: '2026-11-29T12:00:00.000Z',
    }),
  ];
}

export function defaultCollections(): Array<
  Omit<KnowledgeCollection, 'documents' | 'chunkCount' | 'lastIngestedAt'>
> {
  return [
    {
      id: HR_COLLECTION_ID,
      name: 'Políticas de RH',
      description: 'Regras de férias, reembolso e benefícios.',
      createdAt: BASE_DATE,
      updatedAt: BASE_DATE,
    },
    {
      id: SUPPORT_COLLECTION_ID,
      name: 'Atendimento',
      description: '',
      createdAt: BASE_DATE,
      updatedAt: BASE_DATE,
    },
  ];
}

export function okStatus(): KnowledgeStatus {
  return {
    vectorStore: { reachable: true, indexReady: true },
    embedding: {
      configured: true,
      model: 'openai/text-embedding-3-small',
      dimensions: 1536,
    },
    chunks: 8,
    vectors: 8,
    diverged: false,
    reindexing: false,
    limits: {
      maxFileBytes: 25 * 1024 * 1024,
      maxFiles: 20,
      maxTextChars: 200_000,
      searchTopK: 5,
    },
  };
}
