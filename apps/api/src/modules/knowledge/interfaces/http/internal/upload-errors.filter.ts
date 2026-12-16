import {
  type ArgumentsHost,
  BadRequestException,
  Catch,
  type ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';

/** Mensagens do multer (em inglês, vindas do Nest) → pt-BR (I11). */
const MESSAGES: Record<string, string> = {
  'File too large': 'Um dos arquivos passa do tamanho máximo permitido.',
  'Too many files': 'Arquivos demais num só envio.',
  'Unexpected file field': 'Envie os arquivos no campo "files".',
  'Too many parts': 'Requisição com partes demais.',
  'Too many fields': 'Requisição com campos demais.',
  'Multipart: Boundary not found':
    'A requisição precisa ser multipart/form-data.',
};

/** Só no endpoint de upload: reescreve os erros do multer em português. */
@Catch(PayloadTooLargeException, BadRequestException)
export class UploadErrorsFilter implements ExceptionFilter {
  catch(
    exception: PayloadTooLargeException | BadRequestException,
    host: ArgumentsHost,
  ): void {
    const response = host.switchToHttp().getResponse<Response>();
    const status = exception.getStatus();
    const translated = MESSAGES[exception.message];
    response.status(status).json(
      translated
        ? {
            statusCode: status,
            error: status === 413 ? 'Payload Too Large' : 'Bad Request',
            message: translated,
          }
        : exception.getResponse(),
    );
  }
}
