// Contrato do agente (espelha os DTOs da API interna, spec 001). Sem Zod, para
// não levar a biblioteca ao bundle inicial: o schema do formulário fica em
// `schemas.ts`, carregado só com o formulário.

export const AGENT_STATUSES = ['active', 'archived'] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

export const AGENT_STATUS_FILTERS = ['active', 'archived', 'all'] as const;
export type AgentStatusFilter = (typeof AGENT_STATUS_FILTERS)[number];

export const NAME_MAX = 100;
export const DESCRIPTION_MAX = 500;
export const INSTRUCTIONS_MAX = 20_000;

export interface Agent {
  id: string;
  name: string;
  description: string;
  status: AgentStatus;
  instructions: string;
  model: string;
  triggers: {
    endpoint: { enabled: boolean };
    cron: { enabled: boolean; expression: string | null; timezone: string };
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

export interface CreateAgentRequest {
  name: string;
  description?: string;
  instructions: string;
  model: string;
  triggers?: {
    endpoint?: { enabled?: boolean };
    cron?: { enabled?: boolean; expression?: string; timezone?: string };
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
};
