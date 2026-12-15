import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  MemoryDomainError,
  MemoryNotFoundError,
} from '../../../memory.errors.js';

/** Traduz erros de domínio da memória para HTTP (RF17/RF18). */
@Catch(MemoryDomainError)
export class MemoryErrorsFilter implements ExceptionFilter<MemoryDomainError> {
  catch(error: MemoryDomainError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (error instanceof MemoryNotFoundError) {
      response.status(HttpStatus.NOT_FOUND).json({
        statusCode: HttpStatus.NOT_FOUND,
        error: 'Not Found',
        message: error.message,
      });
      return;
    }
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'Erro interno',
    });
  }
}
