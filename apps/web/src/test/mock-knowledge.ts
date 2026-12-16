// API simulada da base de conhecimento (spec 005), em memória. Usada pela
// `MockAgentsDb` para os testes de componente (MSW) e os E2E (Playwright).
import type {
  KnowledgeCollection,
  KnowledgeDocument,
  KnowledgeStatus,
  RejectedFile,
} from '../features/knowledge/types';
import { fixtureId } from './fixtures/agents';
import {
  defaultCollections,
  defaultDocuments,
  okStatus,
} from './fixtures/knowledge';

/** Arquivo recebido num multipart (só o que o mock precisa). */
export interface MockFile {
  name: string;
  size: number;
}

type Response = { status: number; body?: unknown };

type StoredCollection = ReturnType<typeof defaultCollections>[number];

const notFound = (message: string): Response => ({
  status: 404,
  body: { statusCode: 404, error: 'Not Found', message },
});
const ACCEPTED = ['.md', '.markdown', '.txt', '.pdf', '.docx', '.doc'];

export class MockKnowledgeDb {
  collections: StoredCollection[] = [];
  documents: KnowledgeDocument[] = [];
  status: KnowledgeStatus = okStatus();
  /** Ids de coleções usadas por versões de agentes. */
  usage = new Map<string, { versions: number; agents: number }>();
  /** `true` para manter os documentos novos em `pending`. */
  holdProcessing = false;
  private created = 0;

  constructor(withDefaults = true) {
    this.reset(withDefaults);
  }

  reset(withDefaults = true) {
    this.collections = withDefaults ? defaultCollections() : [];
    this.documents = withDefaults ? defaultDocuments() : [];
    this.status = okStatus();
    this.usage = new Map();
    this.holdProcessing = false;
    this.created = 0;
  }

  handle(
    method: string,
    path: string,
    query: URLSearchParams,
    body: unknown,
  ): Response {
    if (path === '/knowledge/status' && method === 'GET') {
      return { status: 200, body: this.status };
    }
    if (path === '/knowledge/reindex' && method === 'POST') {
      this.status = {
        ...this.status,
        diverged: false,
        vectors: this.status.chunks,
      };
      return { status: 202, body: { started: true } };
    }
    if (path === '/knowledge/search' && method === 'POST') {
      return this.search(
        body as { query: string; collectionIds: string[]; topK?: number },
      );
    }
    if (path === '/knowledge/collections') {
      if (method === 'GET') {
        this.advance();
        return {
          status: 200,
          body: { items: this.collections.map((c) => this.present(c)) },
        };
      }
      if (method === 'POST')
        return this.createCollection(
          body as { name: string; description?: string },
        );
    }
    const docMatch = /^\/knowledge\/documents\/([^/]+)$/.exec(path);
    if (docMatch) {
      const doc = this.documents.find(
        (d) => d.id === decodeURIComponent(docMatch[1]),
      );
      if (!doc) return notFound('Documento não encontrado');
      if (method === 'DELETE') {
        if (doc.status === 'processing') {
          return {
            status: 409,
            body: { statusCode: 409, message: 'Documento em processamento' },
          };
        }
        this.documents = this.documents.filter((d) => d !== doc);
        return { status: 204 };
      }
      return {
        status: 200,
        body: {
          ...doc,
          collectionName: this.findCollection(doc.collectionId)?.name ?? '',
          preview: [],
        },
      };
    }
    const match =
      /^\/knowledge\/collections\/([^/]+)(?:\/(documents)(?:\/(text|files))?)?$/.exec(
        path,
      );
    if (!match) return notFound('Rota não encontrada');
    const collection = this.findCollection(decodeURIComponent(match[1]));
    if (!collection) return notFound('Coleção não encontrada');
    if (match[3] === 'text' && method === 'POST') {
      return this.ingestText(
        collection,
        body as { title: string; content: string },
      );
    }
    if (match[3] === 'files' && method === 'POST') {
      return this.ingestFiles(
        collection,
        (body as { files?: MockFile[] })?.files ?? [],
      );
    }
    if (match[2] === 'documents' && method === 'GET') {
      this.advance();
      return { status: 200, body: this.listDocuments(collection.id, query) };
    }
    if (method === 'GET') {
      this.advance();
      return {
        status: 200,
        body: {
          ...this.present(collection),
          usage: this.usage.get(collection.id) ?? { versions: 0, agents: 0 },
        },
      };
    }
    if (method === 'PATCH') {
      const input = body as { name?: string; description?: string };
      if (
        input.name !== undefined &&
        this.nameTaken(input.name, collection.id)
      ) {
        return {
          status: 409,
          body: {
            statusCode: 409,
            message: 'Já existe uma coleção com esse nome',
          },
        };
      }
      Object.assign(collection, {
        name: input.name?.trim() ?? collection.name,
        description: input.description ?? collection.description,
        updatedAt: new Date().toISOString(),
      });
      return { status: 200, body: this.present(collection) };
    }
    if (method === 'DELETE') {
      this.collections = this.collections.filter((c) => c !== collection);
      this.documents = this.documents.filter(
        (d) => d.collectionId !== collection.id,
      );
      return { status: 204 };
    }
    return notFound('Rota não encontrada');
  }

  present(collection: StoredCollection): KnowledgeCollection {
    const docs = this.documents.filter((d) => d.collectionId === collection.id);
    const count = (status: KnowledgeDocument['status']) =>
      docs.filter((d) => d.status === status).length;
    const ready = docs.filter((d) => d.status === 'ready');
    return {
      ...collection,
      documents: {
        pending: count('pending'),
        processing: count('processing'),
        ready: count('ready'),
        failed: count('failed'),
        total: docs.length,
      },
      chunkCount: ready.reduce((sum, d) => sum + (d.chunkCount ?? 0), 0),
      lastIngestedAt:
        ready
          .map((d) => d.processedAt ?? d.createdAt)
          .sort()
          .at(-1) ?? null,
    };
  }

  private findCollection(id: string) {
    return this.collections.find((c) => c.id === id);
  }

  private nameTaken(name: string, exceptId?: string) {
    return this.collections.some(
      (c) =>
        c.id !== exceptId && c.name.toLowerCase() === name.trim().toLowerCase(),
    );
  }

  private createCollection(input: {
    name: string;
    description?: string;
  }): Response {
    if (this.nameTaken(input.name)) {
      return {
        status: 409,
        body: {
          statusCode: 409,
          message: 'Já existe uma coleção com esse nome',
        },
      };
    }
    this.created += 1;
    const now = new Date().toISOString();
    const collection: StoredCollection = {
      id: fixtureId(7500 + this.created),
      name: input.name.trim(),
      description: input.description ?? '',
      createdAt: now,
      updatedAt: now,
    };
    this.collections.unshift(collection);
    return { status: 201, body: this.present(collection) };
  }

  private blocked(): Response | null {
    if (!this.status.embedding.configured) {
      return {
        status: 422,
        body: {
          statusCode: 422,
          code: 'embedding_key_missing',
          message: 'Falta a chave OPENAI_API_KEY.',
        },
      };
    }
    if (!this.status.vectorStore.reachable) {
      return {
        status: 503,
        body: {
          statusCode: 503,
          code: 'vector_store_unavailable',
          message: 'O Pinecone não está respondendo.',
        },
      };
    }
    return null;
  }

  private newDocument(
    collectionId: string,
    fields: Partial<KnowledgeDocument>,
  ): KnowledgeDocument {
    this.created += 1;
    const now = new Date().toISOString();
    const doc: KnowledgeDocument = {
      id: fixtureId(7600 + this.created),
      collectionId,
      title: 'Documento',
      sourceType: 'text',
      fileName: null,
      mimeType: null,
      sizeBytes: 0,
      status: 'pending',
      error: null,
      charCount: null,
      chunkCount: null,
      embeddingTokens: null,
      createdAt: now,
      updatedAt: now,
      processedAt: null,
      ...fields,
    };
    this.documents.unshift(doc);
    return doc;
  }

  private ingestText(
    collection: StoredCollection,
    input: { title: string; content: string },
  ): Response {
    const blocked = this.blocked();
    if (blocked) return blocked;
    const doc = this.newDocument(collection.id, {
      title: input.title.trim(),
      sizeBytes: new TextEncoder().encode(input.content).length,
    });
    return { status: 202, body: doc };
  }

  private ingestFiles(
    collection: StoredCollection,
    files: MockFile[],
  ): Response {
    const blocked = this.blocked();
    if (blocked) return blocked;
    const documents: KnowledgeDocument[] = [];
    const rejected: RejectedFile[] = [];
    for (const file of files) {
      const dot = file.name.lastIndexOf('.');
      const ext = dot > 0 ? file.name.slice(dot).toLowerCase() : '';
      if (!ACCEPTED.includes(ext)) {
        rejected.push({
          fileName: file.name,
          reason: 'unsupported_type',
          message: 'Tipo de arquivo não aceito.',
        });
        continue;
      }
      if (file.name.startsWith('corrompido')) {
        rejected.push({
          fileName: file.name,
          reason: 'invalid_content',
          message: 'O conteúdo não corresponde à extensão.',
        });
        continue;
      }
      documents.push(
        this.newDocument(collection.id, {
          title: file.name.slice(0, dot),
          sourceType: 'file',
          fileName: file.name,
          sizeBytes: file.size,
        }),
      );
    }
    return { status: 202, body: { documents, rejected } };
  }

  /** A cada leitura, a fila anda um passo (pending → processing → ready). */
  private advance() {
    if (this.holdProcessing) return;
    for (const doc of this.documents) {
      if (doc.status === 'processing') {
        const failed = doc.fileName?.startsWith('escaneado') ?? false;
        Object.assign(
          doc,
          failed
            ? { status: 'failed', error: 'Nenhum texto encontrado no arquivo.' }
            : {
                status: 'ready',
                chunkCount: 2,
                charCount: 1200,
                embeddingTokens: 300,
                processedAt: new Date().toISOString(),
              },
        );
      } else if (doc.status === 'pending') {
        doc.status = 'processing';
      }
    }
  }

  private listDocuments(collectionId: string, query: URLSearchParams) {
    const status = query.get('status');
    const limit = Number(query.get('limit') ?? 20);
    const offset = Number(query.get('offset') ?? 0);
    const items = this.documents
      .filter(
        (d) =>
          d.collectionId === collectionId && (!status || d.status === status),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      items: items.slice(offset, offset + limit),
      total: items.length,
      limit,
      offset,
    };
  }

  private search(input: {
    query: string;
    collectionIds: string[];
    topK?: number;
  }): Response {
    const blocked = this.blocked();
    if (blocked) return blocked;
    const words = input.query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 3);
    const items = this.documents
      .filter(
        (d) =>
          d.status === 'ready' && input.collectionIds.includes(d.collectionId),
      )
      .map((d) => ({
        chunkId: fixtureId(8000 + this.documents.indexOf(d)),
        documentId: d.id,
        documentTitle: d.title,
        collectionId: d.collectionId,
        collectionName: this.findCollection(d.collectionId)?.name ?? '',
        chunkIndex: 0,
        content: `Trecho de “${d.title}”.`,
        score: words.some((w) => d.title.toLowerCase().includes(w))
          ? 0.82
          : 0.41,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, input.topK ?? 5);
    return { status: 200, body: { items } };
  }
}
