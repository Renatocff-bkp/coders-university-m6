// Conversões entre o agente da API, os valores do formulário e os corpos de
// POST/PATCH (regras do RF16 e RF17.1 da spec 003).
import { browserTimeZone } from '@/lib/time-zones';

import { isKnownModel } from './models';
import { KNOWLEDGE_TOOL_ID, normalizeTools } from './tools';
import {
  parseTemperature,
  type Agent,
  type AgentFormValues,
  type CreateAgentRequest,
  type UpdateAgentRequest,
} from './types';

/** Modelo pré-selecionado na criação. */
export const DEFAULT_MODEL = 'anthropic/claude-sonnet-5-5';

export function emptyFormValues(): AgentFormValues {
  return {
    name: '',
    description: '',
    instructions: '',
    objective: '',
    temperature: '',
    executionMode: 'loop',
    model: DEFAULT_MODEL,
    memoryEnabled: true,
    endpointEnabled: true,
    cronEnabled: false,
    cronExpression: '',
    cronTimezone: browserTimeZone(),
    tools: [],
    knowledgeCollectionIds: [],
    requiresApproval: false,
    agentTriggerEnabled: false,
    agentTriggerTargetId: '',
  };
}

export function agentToFormValues(agent: Agent): AgentFormValues {
  const { cron, endpoint, agent: chain } = agent.triggers;
  return {
    name: agent.name,
    description: agent.description,
    instructions: agent.instructions,
    objective: agent.objective,
    temperature:
      agent.temperature === null
        ? ''
        : agent.temperature.toLocaleString('pt-BR', {
            maximumFractionDigits: 2,
          }),
    executionMode: agent.executionMode,
    // Modelo fora da lista: o Select abre vazio e o envio fica bloqueado.
    model: isKnownModel(agent.model) ? agent.model : '',
    memoryEnabled: agent.memory.enabled,
    endpointEnabled: endpoint.enabled,
    cronEnabled: cron.enabled,
    cronExpression: cron.expression ?? '',
    cronTimezone: cron.timezone,
    tools: normalizeTools(agent.tools),
    knowledgeCollectionIds: [...agent.knowledgeCollectionIds],
    requiresApproval: agent.requiresApproval,
    agentTriggerEnabled: chain.enabled,
    agentTriggerTargetId: chain.targetAgentId ?? '',
  };
}

/** Coleções que valem: só com a tool ligada; sem repetir, em ordem estável. */
export function collectionIdsFor(values: AgentFormValues): string[] {
  if (!values.tools.includes(KNOWLEDGE_TOOL_ID)) return [];
  return [...new Set(values.knowledgeCollectionIds)].sort();
}

export function toCreateRequest(values: AgentFormValues): CreateAgentRequest {
  const description = values.description.trim();
  const objective = values.objective.trim();
  const temperature = parseTemperature(values.temperature);
  return {
    name: values.name.trim(),
    ...(description ? { description } : {}),
    instructions: values.instructions,
    ...(objective ? { objective } : {}),
    ...(temperature === null ? {} : { temperature }),
    // 'loop' é o padrão da API: só envia quando muda algo.
    ...(values.executionMode === 'loop'
      ? {}
      : { executionMode: values.executionMode }),
    model: values.model,
    tools: normalizeTools(values.tools),
    ...(values.tools.includes(KNOWLEDGE_TOOL_ID)
      ? { knowledgeCollectionIds: collectionIdsFor(values) }
      : {}),
    // Desligada é o padrão da API: só envia quando liga.
    ...(values.requiresApproval ? { requiresApproval: true } : {}),
    // Ligada é o padrão da API: só envia quando desliga.
    ...(values.memoryEnabled ? {} : { memory: { enabled: false } }),
    triggers: {
      endpoint: { enabled: values.endpointEnabled },
      agent: values.agentTriggerEnabled
        ? { enabled: true, targetAgentId: values.agentTriggerTargetId }
        : { enabled: false },
      // Com a agenda desligada o fuso não é enviado (a API usa UTC).
      cron: values.cronEnabled
        ? {
            enabled: true,
            expression: values.cronExpression.trim(),
            timezone: values.cronTimezone,
          }
        : { enabled: false },
    },
  };
}

/**
 * Corpo do PATCH com apenas os campos alterados. Agenda desligada envia só
 * `{ enabled: false }`, preservando a expressão e o fuso salvos.
 */
export function toUpdateRequest(
  agent: Agent,
  values: AgentFormValues,
): UpdateAgentRequest {
  const body: UpdateAgentRequest = {};
  const name = values.name.trim();
  const description = values.description.trim();

  if (name !== agent.name) body.name = name;
  if (description !== agent.description) body.description = description;
  if (values.instructions !== agent.instructions) {
    body.instructions = values.instructions;
  }
  const objective = values.objective.trim();
  if (objective !== agent.objective) body.objective = objective;
  // Campo vazio volta ao padrão do provedor (null).
  const temperature = parseTemperature(values.temperature);
  if (temperature !== agent.temperature) body.temperature = temperature;
  if (values.executionMode !== agent.executionMode) {
    body.executionMode = values.executionMode;
  }
  if (values.model !== agent.model) body.model = values.model;
  const tools = normalizeTools(values.tools);
  if (tools.join(',') !== normalizeTools(agent.tools).join(',')) {
    body.tools = tools;
  }

  const collections = collectionIdsFor(values);
  if (
    collections.join(',') !== [...agent.knowledgeCollectionIds].sort().join(',')
  ) {
    body.knowledgeCollectionIds = collections;
  }

  if (values.requiresApproval !== agent.requiresApproval) {
    body.requiresApproval = values.requiresApproval;
  }

  if (values.memoryEnabled !== agent.memory.enabled) {
    body.memory = { enabled: values.memoryEnabled };
  }

  const triggers: NonNullable<UpdateAgentRequest['triggers']> = {};
  if (values.endpointEnabled !== agent.triggers.endpoint.enabled) {
    triggers.endpoint = { enabled: values.endpointEnabled };
  }

  const saved = agent.triggers.cron;
  if (!values.cronEnabled) {
    if (saved.enabled) triggers.cron = { enabled: false };
  } else {
    const cron: NonNullable<typeof triggers.cron> = {};
    const expression = values.cronExpression.trim();
    if (!saved.enabled) cron.enabled = true;
    if (expression !== (saved.expression ?? '')) cron.expression = expression;
    if (values.cronTimezone !== saved.timezone) {
      cron.timezone = values.cronTimezone;
    }
    if (Object.keys(cron).length > 0) triggers.cron = cron;
  }

  // Trigger Agent desligado envia só `{ enabled: false }`, preservando o alvo.
  const chain = agent.triggers.agent;
  if (!values.agentTriggerEnabled) {
    if (chain.enabled) triggers.agent = { enabled: false };
  } else if (
    !chain.enabled ||
    values.agentTriggerTargetId !== (chain.targetAgentId ?? '')
  ) {
    triggers.agent = {
      ...(chain.enabled ? {} : { enabled: true }),
      targetAgentId: values.agentTriggerTargetId,
    };
  }

  if (Object.keys(triggers).length > 0) body.triggers = triggers;
  return body;
}
