// Erros de domínio da base de conhecimento. A tradução para HTTP fica em
// `interfaces/http/internal/knowledge-errors.filter.ts`.

export abstract class KnowledgeDomainError extends Error {
  override name = this.constructor.name;
}

export class CollectionNotFoundError extends KnowledgeDomainError {
  constructor() {
    super('Coleção não encontrada');
  }
}

export class DocumentNotFoundError extends KnowledgeDomainError {
  constructor() {
    super('Documento não encontrado');
  }
}

export class CollectionNameTakenError extends KnowledgeDomainError {
  constructor() {
    super('Já existe uma coleção com esse nome');
  }
}

export class DuplicateContentError extends KnowledgeDomainError {
  constructor(readonly existingDocumentId: string) {
    super('Esse conteúdo já existe nesta coleção');
  }
}

export class DocumentProcessingError extends KnowledgeDomainError {
  constructor() {
    super('O documento está sendo processado; aguarde terminar para excluí-lo');
  }
}

export class EmbeddingKeyMissingError extends KnowledgeDomainError {
  constructor() {
    super(
      'A chave do provedor de embeddings (OPENAI_API_KEY) não está configurada na API',
    );
  }
}

export class VectorStoreUnavailableError extends KnowledgeDomainError {
  constructor() {
    super(
      'O índice vetorial (Pinecone) não está acessível. Rode `bun run infra:up` e tente de novo',
    );
  }
}

export class ReindexInProgressError extends KnowledgeDomainError {
  constructor() {
    super('Já há uma reindexação em andamento');
  }
}

export class NoFilesError extends KnowledgeDomainError {
  constructor() {
    super('Envie ao menos um arquivo no campo "files"');
  }
}
