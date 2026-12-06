// Contrato do agente (espelha os DTOs da API interna, specs 001 e 002). Sem Zod, para
// não levar a biblioteca ao bundle inicial: o schema do formulário fica em
// `schemas.ts`, carregado só com o formulário.

export const AGENT_STATUSES = ['active', 'archived'] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

export const AGENT_STATUS_FILTERS = ['active', 'archived', 'all'] as const;
export type AgentStatusFilter = (typeof AGENT_STATUS_FILTERS)[number];

export const NAME_MAX = 100;
export const DESCRIPTION_MAX = 500;
export const INSTRUCTIONS_MAX = 20_000;

/** Por que o agente não pode ser executado manualmente agora (spec 002, RF4). */
export const RUNNABLE_REASONS = [
  'archived',
  'endpoint_disabled',
  'model_not_allowed',
  'provider_key_missing',
] as const;
export type RunnableReason = (typeof RUNNABLE_REASONS)[number];

export type AgentRunnable =
  { manual: true; reason: null } | { manual: false; reason: RunnableReason };

export interface Agent {
  id: string;
  name: string;
  description: string;
  status: AgentStatus;
  instructions: string;
  model: string;
  /** Número da versão atual (instruções + modelo + tools). */
  currentVersion: number;
  /** Ids das tools habilitadas na versão atual. */
  tools: string[];
  runnable: AgentRunnable;
  triggers: {
    endpoint: { enabled: boolean };
    cron: { enabled: boolean; expression: string | null; timezone: string };
    /** Ao terminar com sucesso, dispara outro agente (trigger Agent). */
    agent: {
      enabled: boolean;
      targetAgentId: string | null;
      target: { id: string; name: string; status: AgentStatus } | null;
    };
  };
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface AgentPage {
  items: Agent[];
  total: number;
  limit: number;
  offset: number;
}

export interface AgentVersionSummary {
  number: number;
  model: string;
  tools: string[];
  createdAt: string;
  current: boolean;
}

export interface AgentVersion extends AgentVersionSummary {
  instructions: string;
}

export interface AgentVersionPage {
  items: AgentVersionSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface AgentVersionSummary {
  number: number;
  model: string;
  createdAt: string;
  current: boolean;
}

export interface AgentVersion extends AgentVersionSummary {
  instructions: string;
}

export interface AgentVersionPage {
  items: AgentVersionSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface CreateAgentRequest {
  name: string;
  description?: string;
  instructions: string;
  model: string;
  tools?: string[];
  triggers?: {
    endpoint?: { enabled?: boolean };
    cron?: { enabled?: boolean; expression?: string; timezone?: string };
    agent?: { enabled?: boolean; targetAgentId?: string | null };
  };
}

export type UpdateAgentRequest = Partial<CreateAgentRequest>;

/** Campos do formulário que podem receber erro da API (`issues[].path`). */
export const FORM_FIELD_PATHS = [
  'name',
  'description',
  'instructions',
  'model',
  'triggers.cron.expression',
  'triggers.cron.timezone',
  'tools',
  'triggers.agent.targetAgentId',
] as const;
export type FormFieldPath = (typeof FORM_FIELD_PATHS)[number];

export function isFormFieldPath(path: string): path is FormFieldPath {
  return (FORM_FIELD_PATHS as readonly string[]).includes(path);
}

export interface AgentFormValues {
  name: string;
  description: string;
  instructions: string;
  /** `''` quando nenhum modelo disponível está escolhido. */
  model: string;
  endpointEnabled: boolean;
  cronEnabled: boolean;
  cronExpression: string;
  cronTimezone: string;
  tools: string[];
  agentTriggerEnabled: boolean;
  /** `''` quando nenhum agente está escolhido. */
  agentTriggerTargetId: string;
}

export type AgentFormField = keyof AgentFormValues;

/** Caminho de `issues` da API → campo do formulário. */
export const API_PATH_TO_FIELD: Record<FormFieldPath, AgentFormField> = {
  name: 'name',
  description: 'description',
  instructions: 'instructions',
  model: 'model',
  'triggers.cron.expression': 'cronExpression',
  'triggers.cron.timezone': 'cronTimezone',
  tools: 'tools',
  'triggers.agent.targetAgentId': 'agentTriggerTargetId',
};
