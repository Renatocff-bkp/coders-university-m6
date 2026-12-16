import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  CollectionNameTakenError,
  CollectionNotFoundError,
  DocumentNotFoundError,
  DocumentProcessingError,
  DuplicateContentError,
  EmbeddingKeyMissingError,
  KnowledgeDomainError,
  NoFilesError,
  ReindexInProgressError,
  VectorStoreUnavailableError,
} from '../../../knowledge.errors.js';

/** Traduz erros de domínio da base de conhecimento para HTTP. */
@Catch(KnowledgeDomainError)
export class KnowledgeErrorsFilter implements ExceptionFilter<KnowledgeDomainError> {
  catch(error: KnowledgeDomainError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, body } = toHttp(error);
    response.status(status).json(body);
  }
}

function toHttp(error: KnowledgeDomainError): { status: number; body: object } {
  if (
    error instanceof CollectionNotFoundError ||
    error instanceof DocumentNotFoundError
  ) {
    return body(HttpStatus.NOT_FOUND, 'Not Found', error.message);
  }
  if (error instanceof DuplicateContentError) {
    return {
      status: HttpStatus.CONFLICT,
      body: {
        statusCode: HttpStatus.CONFLICT,
        error: 'Conflict',
        message: error.message,
        code: 'duplicate',
        documentId: error.existingDocumentId || undefined,
      },
    };
  }
  if (
    error instanceof CollectionNameTakenError ||
    error instanceof DocumentProcessingError ||
    error instanceof ReindexInProgressError
  ) {
    return body(HttpStatus.CONFLICT, 'Conflict', error.message);
  }
  if (error instanceof EmbeddingKeyMissingError) {
    return {
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      body: {
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        error: 'Unprocessable Entity',
        message: error.message,
        code: 'embedding_key_missing',
      },
    };
  }
  if (error instanceof VectorStoreUnavailableError) {
    return {
      status: HttpStatus.SERVICE_UNAVAILABLE,
      body: {
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        error: 'Service Unavailable',
        message: error.message,
        code: 'vector_store_unavailable',
      },
    };
  }
  if (error instanceof NoFilesError) {
    return body(HttpStatus.BAD_REQUEST, 'Bad Request', error.message);
  }
  return body(
    HttpStatus.INTERNAL_SERVER_ERROR,
    'Internal Server Error',
    'Erro interno',
  );
}

function body(statusCode: number, error: string, message: string) {
  return { status: statusCode, body: { statusCode, error, message } };
}
