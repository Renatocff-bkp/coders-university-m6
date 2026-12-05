import { validateCronExpression } from 'cron';

import { isAllowedModel } from '../../shared/mastra/models.js';
import { AgentValidationError, type ValidationIssue } from './agent.errors.js';
import type {
  Agent,
  AgentDraft,
  CreateAgentInput,
  UpdateAgentInput,
} from './agent.types.js';

export const DEFAULT_TIMEZONE = 'UTC';

const timezones: ReadonlySet<string> = new Set([
  ...Intl.supportedValuesOf('timeZone'),
  // Nem todo runtime lista `UTC` em supportedValuesOf, mas é o padrão.
  DEFAULT_TIMEZONE,
]);

export function isValidTimezone(timezone: string): boolean {
  return timezones.has(timezone);
}

/** Cron de exatamente 5 campos, válido pelo pacote `cron` (o mesmo do @nestjs/schedule). */
export function isValidCronExpression(expression: string): boolean {
  const trimmed = expression.trim();
  if (trimmed.split(/\s+/).length !== 5) {
    return false;
  }
  return validateCronExpression(trimmed).valid;
}

/** Aplica os padrões a uma criação. */
export function resolveCreate(input: CreateAgentInput): AgentDraft {
  const cron = input.triggers?.cron;
  return {
    name: input.name,
    description: input.description ?? '',
    instructions: input.instructions,
    model: input.model,
    triggers: {
      endpoint: { enabled: input.triggers?.endpoint?.enabled ?? true },
      cron: {
        enabled: cron?.enabled ?? false,
        expression: normalizeExpression(cron?.expression) ?? null,
        timezone: cron?.timezone ?? DEFAULT_TIMEZONE,
      },
    },
  };
}

/** Mescla uma edição parcial com o estado salvo. */
export function mergeUpdate(
  current: Agent,
  input: UpdateAgentInput,
): AgentDraft {
  const cron = input.triggers?.cron;
  return {
    name: input.name ?? current.name,
    description: input.description ?? current.description,
    instructions: input.instructions ?? current.instructions,
    model: input.model ?? current.model,
    triggers: {
      endpoint: {
        enabled:
          input.triggers?.endpoint?.enabled ??
          current.triggers.endpoint.enabled,
      },
      cron: {
        enabled: cron?.enabled ?? current.triggers.cron.enabled,
        expression:
          normalizeExpression(cron?.expression) ??
          current.triggers.cron.expression,
        timezone: cron?.timezone ?? current.triggers.cron.timezone,
      },
    },
  };
}

export function isEmptyUpdate(input: UpdateAgentInput): boolean {
  return Object.values(input).every((value) => value === undefined);
}

/**
 * Regras de negócio sobre o estado final (criação ou edição já mesclada).
 * `expression` e `timezone` são sempre validados quando presentes; com o cron
 * desligado, só deixa de ser obrigatório ter `expression`.
 */
export function validateDraft(draft: AgentDraft): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { cron } = draft.triggers;

  if (!isAllowedModel(draft.model)) {
    issues.push({ path: 'model', message: 'modelo não permitido' });
  }

  if (cron.expression !== null) {
    if (!isValidCronExpression(cron.expression)) {
      issues.push({
        path: 'triggers.cron.expression',
        message: 'expressão cron inválida',
      });
    }
  } else if (cron.enabled) {
    issues.push({
      path: 'triggers.cron.expression',
      message: 'expressão cron obrigatória quando o cron está habilitado',
    });
  }

  if (!isValidTimezone(cron.timezone)) {
    issues.push({
      path: 'triggers.cron.timezone',
      message: 'timezone inválida',
    });
  }

  return issues;
}

export function assertValidDraft(draft: AgentDraft): void {
  const issues = validateDraft(draft);
  if (issues.length > 0) {
    throw new AgentValidationError(issues);
  }
}

function normalizeExpression(expression: string | undefined) {
  return expression === undefined ? undefined : expression.trim();
}
