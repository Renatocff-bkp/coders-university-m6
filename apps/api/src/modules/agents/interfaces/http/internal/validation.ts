import {
  type ArgumentMetadata,
  BadRequestException,
  Injectable,
  StandardSchemaValidationPipe,
  type StandardSchemaValidationPipeOptions,
} from '@nestjs/common';

import type { ValidationIssue } from '../../../agent.errors.js';

/** Issue de Standard Schema, tipada a partir do próprio `@nestjs/common`. */
type SchemaIssue = Parameters<
  NonNullable<StandardSchemaValidationPipeOptions['exceptionFactory']>
>[0][number];

export interface BadRequestBody {
  statusCode: 400;
  error: 'Bad Request';
  message: string[];
  issues: ValidationIssue[];
}

/** Corpo padrão de `400` da API interna: `message` legível + `issues` por campo. */
export function badRequestBody(
  issues: readonly ValidationIssue[],
): BadRequestBody {
  return {
    statusCode: 400,
    error: 'Bad Request',
    message: issues.map(({ path, message }) =>
      path ? `${path}: ${message}` : message,
    ),
    issues: [...issues],
  };
}

/**
 * Converte issues de Standard Schema em `{ path, message }` com notação de
 * ponto. `prefix` é o nome do parâmetro (ex.: `id` em `@Param('id')`). Chaves
 * desconhecidas viram uma issue por chave, no caminho da própria chave.
 */
export function toValidationIssues(
  issues: readonly SchemaIssue[],
  prefix?: string,
): ValidationIssue[] {
  return issues.flatMap((issue) => {
    const base = [
      ...(prefix ? [prefix] : []),
      ...(issue.path ?? []).map((segment) =>
        String(typeof segment === 'object' ? segment.key : segment),
      ),
    ];
    const keys = (issue as { keys?: unknown }).keys;
    if (Array.isArray(keys) && keys.length > 0) {
      return keys.map((key) => ({
        path: [...base, String(key)].join('.'),
        message: 'campo desconhecido',
      }));
    }
    return [{ path: base.join('.'), message: issue.message }];
  });
}

/** `StandardSchemaValidationPipe` que responde no formato `badRequestBody`. */
@Injectable()
export class InternalValidationPipe extends StandardSchemaValidationPipe {
  override async transform<T = unknown>(
    value: T,
    metadata: ArgumentMetadata,
  ): Promise<T> {
    const schema = metadata.schema;
    if (!schema || !this.toValidate(metadata)) {
      return value;
    }
    this.stripProtoKeys(value);
    const result = await this.validate<T>(value, schema);
    if (result.issues) {
      throw new BadRequestException(
        badRequestBody(toValidationIssues(result.issues, metadata.data)),
      );
    }
    return result.value;
  }
}
