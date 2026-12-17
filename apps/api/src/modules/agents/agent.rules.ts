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
import {
  DEFAULT_EXECUTION_MODE,
  type AgentDraft,
  type AgentRunnable,
  type RunnableReason,
  type StoredAgent,
  type CreateAgentInput,
  type UpdateAgentInput,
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
    objective: (input.objective ?? '').trim(),
    temperature: input.temperature ?? null,
    executionMode: input.executionMode ?? DEFAULT_EXECUTION_MODE,
    knowledgeCollectionIds: normalizeCollectionIds(
      input.knowledgeCollectionIds ?? [],
    ),
    requiresApproval: input.requiresApproval ?? false,
    memory: { enabled: input.memory?.enabled ?? true },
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
  const tools =
    input.tools === undefined ? current.tools : normalizeToolIds(input.tools);
  return {
    name: input.name ?? current.name,
    description: input.description ?? current.description,
    instructions: input.instructions ?? current.instructions,
    model: input.model ?? current.model,
    tools,
    objective:
      input.objective === undefined
        ? current.objective
        : input.objective.trim(),
    temperature:
      input.temperature === undefined ? current.temperature : input.temperature,
    executionMode: input.executionMode ?? current.executionMode,
    knowledgeCollectionIds: mergeCollectionIds(current, input, tools),
    requiresApproval: input.requiresApproval ?? current.requiresApproval,
    memory: { enabled: input.memory?.enabled ?? current.memory.enabled },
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

  const usesKnowledge = draft.tools.includes(KNOWLEDGE_TOOL_ID);
  if (usesKnowledge && draft.knowledgeCollectionIds.length === 0) {
    issues.push({
      path: 'knowledgeCollectionIds',
      message:
        'escolha ao menos uma coleção quando a tool knowledge_search está habilitada',
    });
  }
  if (!usesKnowledge && draft.knowledgeCollectionIds.length > 0) {
    issues.push({
      path: 'knowledgeCollectionIds',
      message: 'coleções só valem com a tool knowledge_search habilitada',
    });
  }
  if (draft.knowledgeCollectionIds.length > MAX_KNOWLEDGE_COLLECTIONS) {
    issues.push({
      path: 'knowledgeCollectionIds',
      message: `no máximo ${MAX_KNOWLEDGE_COLLECTIONS} coleções`,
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

export const KNOWLEDGE_TOOL_ID = 'knowledge_search';
export const MAX_KNOWLEDGE_COLLECTIONS = 20;

/** Ids únicos e ordenados (a comparação de versões depende disso). */
export function normalizeCollectionIds(ids: readonly string[]): string[] {
  return [...new Set(ids.map((id) => id.toLowerCase()))].sort();
}

/**
 * Num PATCH, sem `knowledgeCollectionIds`, mantém as atuais; se a edição
 * desliga a tool, as coleções saem junto (não sobram coleções sem tool).
 */
function mergeCollectionIds(
  current: StoredAgent,
  input: UpdateAgentInput,
  tools: readonly string[],
): string[] {
  if (input.knowledgeCollectionIds !== undefined) {
    return normalizeCollectionIds(input.knowledgeCollectionIds);
  }
  return tools.includes(KNOWLEDGE_TOOL_ID)
    ? normalizeCollectionIds(current.knowledgeCollectionIds)
    : [];
}

function normalizeExpression(expression: string | undefined) {
  return expression === undefined ? undefined : expression.trim();
}

type VersionedFields =
  | 'instructions'
  | 'model'
  | 'tools'
  | 'objective'
  | 'temperature'
  | 'executionMode'
  | 'knowledgeCollectionIds'
  | 'requiresApproval';

/**
 * Uma edição cria nova versão quando muda o que afeta a execução: modelo,
 * tools, objetivo, temperatura, modo de execução, exigência de aprovação
 * (spec 007) ou instruções (ignorando espaços nas pontas). Nome, descrição e
 * triggers não versionam (spec 002, D3).
 */
export function createsNewVersion(
  current: Pick<StoredAgent, VersionedFields>,
  draft: Pick<AgentDraft, VersionedFields>,
): boolean {
  return (
    draft.model !== current.model ||
    draft.temperature !== current.temperature ||
    draft.executionMode !== current.executionMode ||
    draft.requiresApproval !== current.requiresApproval ||
    draft.instructions.trim() !== current.instructions.trim() ||
    draft.objective.trim() !== current.objective.trim() ||
    normalizeToolIds(draft.tools).join(',') !==
      normalizeToolIds(current.tools).join(',') ||
    normalizeCollectionIds(draft.knowledgeCollectionIds).join(',') !==
      normalizeCollectionIds(current.knowledgeCollectionIds).join(',')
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
