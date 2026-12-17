import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  RunAnswersInvalidError,
  RunApprovalInvalidError,
  RunDomainError,
  RunNotFoundError,
  RunNotWaitingApprovalError,
  RunNotWaitingError,
  RunPlanRoundsExceededError,
  RunRefusedError,
} from '../../../run.errors.js';

/** Traduz erros de domínio de execuções para HTTP (RF7/RF17). */
@Catch(RunDomainError)
export class RunErrorsFilter implements ExceptionFilter<RunDomainError> {
  catch(error: RunDomainError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, body } = toRunHttp(error);
    response.status(status).json(body);
  }
}

export function toRunHttp(error: RunDomainError): {
  status: number;
  body: { statusCode: number; error: string; message: string; reason?: string };
} {
  if (error instanceof RunNotFoundError) {
    return httpError(HttpStatus.NOT_FOUND, 'Not Found', error.message);
  }
  if (
    error instanceof RunNotWaitingError ||
    error instanceof RunNotWaitingApprovalError
  ) {
    return httpError(HttpStatus.CONFLICT, 'Conflict', error.message);
  }
  if (
    error instanceof RunAnswersInvalidError ||
    error instanceof RunApprovalInvalidError
  ) {
    return httpError(HttpStatus.BAD_REQUEST, 'Bad Request', error.message);
  }
  if (error instanceof RunPlanRoundsExceededError) {
    return httpError(
      HttpStatus.UNPROCESSABLE_ENTITY,
      'Unprocessable Entity',
      error.message,
    );
  }
  if (error instanceof RunRefusedError) {
    const { status, body } = httpError(
      HttpStatus.UNPROCESSABLE_ENTITY,
      'Unprocessable Entity',
      error.message,
    );
    return { status, body: { ...body, reason: error.reason } };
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
