import { validateCronExpression } from 'cron';

import {
  isAllowedModel,
  providerOf,
  type Provider,
} from '../../shared/mastra/models.js';
import {
  isAgentToolId,
  normalizeToolIds,
} from '../../shared/mastra/tools/tool-catalog.js';
import { AgentValidationError, type ValidationIssue } from './agent.errors.js';
import type {
  AgentDraft,
  AgentRunnable,
  RunnableReason,
  StoredAgent,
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
    tools: normalizeToolIds(input.tools ?? []),
    triggers: {
      endpoint: { enabled: input.triggers?.endpoint?.enabled ?? true },
      cron: {
        enabled: cron?.enabled ?? false,
        expression: normalizeExpression(cron?.expression) ?? null,
        timezone: cron?.timezone ?? DEFAULT_TIMEZONE,
      },
      agent: {
        enabled: input.triggers?.agent?.enabled ?? false,
        targetAgentId: input.triggers?.agent?.targetAgentId ?? null,
      },
    },
  };
}

/** Mescla uma edição parcial com o estado salvo. */
export function mergeUpdate(
  current: StoredAgent,
  input: UpdateAgentInput,
): AgentDraft {
  const cron = input.triggers?.cron;
  const chain = input.triggers?.agent;
  return {
    name: input.name ?? current.name,
    description: input.description ?? current.description,
    instructions: input.instructions ?? current.instructions,
    model: input.model ?? current.model,
    tools:
      input.tools === undefined ? current.tools : normalizeToolIds(input.tools),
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
      agent: {
        enabled: chain?.enabled ?? current.triggers.agent.enabled,
        targetAgentId:
          chain?.targetAgentId === undefined
            ? current.triggers.agent.targetAgentId
            : chain.targetAgentId,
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

  const unknownTools = draft.tools.filter((id) => !isAgentToolId(id));
  if (unknownTools.length > 0) {
    issues.push({
      path: 'tools',
      message: `tool desconhecida: ${unknownTools.join(', ')}`,
    });
  }

  if (
    draft.triggers.agent.enabled &&
    draft.triggers.agent.targetAgentId === null
  ) {
    issues.push({
      path: 'triggers.agent.targetAgentId',
      message:
        'escolha o agente a disparar quando o trigger Agent está habilitado',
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

/**
 * Uma edição cria nova versão quando muda o modelo, as tools ou as instruções (ignorando
 * espaços nas pontas). Nome, descrição e triggers não versionam (spec 002, D3).
 */
export function createsNewVersion(
  current: Pick<StoredAgent, 'instructions' | 'model' | 'tools'>,
  draft: Pick<AgentDraft, 'instructions' | 'model' | 'tools'>,
): boolean {
  return (
    draft.model !== current.model ||
    draft.instructions.trim() !== current.instructions.trim() ||
    normalizeToolIds(draft.tools).join(',') !==
      normalizeToolIds(current.tools).join(',')
  );
}

/**
 * Pode executar manualmente agora? O primeiro motivo da ordem de precedência
 * vence: arquivado → execução manual desligada → modelo fora da lista → chave
 * do provedor ausente (spec 002, RF4).
 */
export function runnableFor(
  agent: Pick<StoredAgent, 'status' | 'model' | 'triggers'>,
  hasProviderKey: (provider: Provider) => boolean,
): AgentRunnable {
  if (agent.status === 'archived') {
    return { manual: false, reason: 'archived' };
  }
  if (!agent.triggers.endpoint.enabled) {
    return { manual: false, reason: 'endpoint_disabled' };
  }
  return (
    runtimeBlocker(agent.model, hasProviderKey) ?? {
      manual: true,
      reason: null,
    }
  );
}

/**
 * O que impede de chamar o modelo, valendo para manual e cron: modelo fora da
 * lista ou chave do provedor ausente. `null` se nada impede.
 */
export type RuntimeBlockerReason = Extract<
  RunnableReason,
  'model_not_allowed' | 'provider_key_missing'
>;

export function runtimeBlocker(
  model: string,
  hasProviderKey: (provider: Provider) => boolean,
): { manual: false; reason: RuntimeBlockerReason } | null {
  const provider = providerOf(model);
  if (!isAllowedModel(model) || provider === null) {
    return { manual: false, reason: 'model_not_allowed' };
  }
  if (!hasProviderKey(provider)) {
    return { manual: false, reason: 'provider_key_missing' };
  }
  return null;
}
