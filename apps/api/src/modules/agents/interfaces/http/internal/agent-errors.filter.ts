import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  AgentArchivedError,
  AgentDomainError,
  AgentNameConflictError,
  AgentNotFoundError,
  AgentValidationError,
  AgentVersionNotFoundError,
} from '../../../agent.errors.js';
import { badRequestBody } from './validation.js';

/** Traduz erros de domínio de agentes para respostas HTTP da API interna. */
@Catch(AgentDomainError)
export class AgentErrorsFilter implements ExceptionFilter<AgentDomainError> {
  catch(error: AgentDomainError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, body } = toHttp(error);
    response.status(status).json(body);
  }
}

export function toHttp(error: AgentDomainError): {
  status: number;
  body: object;
} {
  if (error instanceof AgentValidationError) {
    return {
      status: HttpStatus.BAD_REQUEST,
      body: badRequestBody(error.issues),
    };
  }
  if (
    error instanceof AgentNotFoundError ||
    error instanceof AgentVersionNotFoundError
  ) {
    return httpError(HttpStatus.NOT_FOUND, 'Not Found', error.message);
  }
  if (
    error instanceof AgentNameConflictError ||
    error instanceof AgentArchivedError
  ) {
    return httpError(HttpStatus.CONFLICT, 'Conflict', error.message);
  }
  return httpError(
    HttpStatus.INTERNAL_SERVER_ERROR,
    'Internal Server Error',
    'Erro interno',
  );
}

function httpError(statusCode: number, error: string, message: string) {
  return { status: statusCode, body: { statusCode, error, message } };
}
