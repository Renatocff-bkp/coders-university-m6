// Contrato do agente (espelha os DTOs da API interna, specs 001 e 002). Sem Zod, para
// não levar a biblioteca ao bundle inicial: o schema do formulário fica em
// `schemas.ts`, carregado só com o formulário.

export const AGENT_STATUSES = ['active', 'archived'] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

export const AGENT_STATUS_FILTERS = ['active', 'archived', 'all'] as const;
export type AgentStatusFilter = (typeof AGENT_STATUS_FILTERS)[number];

export const NAME_MAX = 100;
export const DESCRIPTION_MAX = 500;
/** Objetivo do loop do agente. */
export const OBJECTIVE_MAX = 2_000;
export const INSTRUCTIONS_MAX = 20_000;
export const TEMPERATURE_MIN = 0;
export const TEMPERATURE_MAX = 2;

/**
 * Como a versão executa: `loop` (Perceber → Raciocinar → Agir → Observar, com
 * ferramentas e perguntas) ou `single_shot` (uma chamada ao modelo).
 */
export const EXECUTION_MODES = ['loop', 'single_shot'] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

export const EXECUTION_MODE_LABELS: Record<ExecutionMode, string> = {
  loop: 'Loop',
  single_shot: 'Single shot',
};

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
  /** Objetivo do loop (`''` = a entrada da Run é o objetivo). */
  objective: string;
  /** Temperatura do modelo (0 a 2); nula = padrão do provedor. */
  temperature: number | null;
  executionMode: ExecutionMode;
  /** Coleções que a tool `knowledge_search` consulta (spec 005). */
  knowledgeCollectionIds: string[];
  /** Exige aprovação do plano antes de executar (spec 007); versiona. */
  requiresApproval: boolean;
  runnable: AgentRunnable;
  /** Memória de longo prazo e notas da execução (spec 004); não versiona. */
  memory: { enabled: boolean };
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
  temperature: number | null;
  executionMode: ExecutionMode;
  knowledgeCollectionIds: string[];
  requiresApproval: boolean;
  createdAt: string;
  current: boolean;
}

export interface AgentVersion extends AgentVersionSummary {
  instructions: string;
  objective: string;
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
  objective?: string;
  /** Nula volta ao padrão do provedor. */
  temperature?: number | null;
  executionMode?: ExecutionMode;
  knowledgeCollectionIds?: string[];
  requiresApproval?: boolean;
  memory?: { enabled?: boolean };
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
  'objective',
  'temperature',
  'executionMode',
  'model',
  'triggers.cron.expression',
  'triggers.cron.timezone',
  'tools',
  'knowledgeCollectionIds',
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
  objective: string;
  /** Texto do campo; `''` = padrão do provedor. */
  temperature: string;
  executionMode: ExecutionMode;
  /** `''` quando nenhum modelo disponível está escolhido. */
  model: string;
  memoryEnabled: boolean;
  endpointEnabled: boolean;
  cronEnabled: boolean;
  cronExpression: string;
  cronTimezone: string;
  tools: string[];
  /** Coleções da base de conhecimento (com a tool `knowledge_search`). */
  knowledgeCollectionIds: string[];
  /** Exige aprovação do plano antes de executar (spec 007). */
  requiresApproval: boolean;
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
  objective: 'objective',
  temperature: 'temperature',
  executionMode: 'executionMode',
  model: 'model',
  'triggers.cron.expression': 'cronExpression',
  'triggers.cron.timezone': 'cronTimezone',
  tools: 'tools',
  knowledgeCollectionIds: 'knowledgeCollectionIds',
  'triggers.agent.targetAgentId': 'agentTriggerTargetId',
};

/** Temperatura digitada (vírgula ou ponto) → número com 2 casas; inválida vira null. */
export function parseTemperature(value: string): number | null {
  const text = value.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  return Math.round(Number(text) * 100) / 100;
}

/** Temperatura para exibir: `0,7` ou o padrão do provedor. */
export function formatTemperature(value: number | null): string {
  return value === null
    ? 'Padrão do provedor'
    : value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}
