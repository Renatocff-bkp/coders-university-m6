// Tipos de domínio do contexto de agentes. Independentes de HTTP, DTOs e banco.

export const AGENT_STATUSES = ['active', 'archived'] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

/**
 * Modo de execução da versão: `loop` (Perceber → Raciocinar → Agir → Observar,
 * com tools e perguntas ao usuário) ou `single_shot` (uma chamada ao modelo).
 */
export const EXECUTION_MODES = ['loop', 'single_shot'] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];
export const DEFAULT_EXECUTION_MODE: ExecutionMode = 'loop';
export const TEMPERATURE_MIN = 0;
export const TEMPERATURE_MAX = 2;

export const AGENT_STATUS_FILTERS = ['active', 'archived', 'all'] as const;
export type AgentStatusFilter = (typeof AGENT_STATUS_FILTERS)[number];

export interface EndpointTrigger {
  enabled: boolean;
}

export interface CronTrigger {
  enabled: boolean;
  expression: string | null;
  timezone: string;
}

/**
 * Trigger "Agent": ao terminar uma Run com sucesso, dispara o agente alvo com
 * a saída dela como entrada.
 */
export interface AgentChainTrigger {
  enabled: boolean;
  targetAgentId: string | null;
}

/** Agente alvo do trigger, como está agora (pode ter sido arquivado). */
export interface AgentTriggerTarget {
  id: string;
  name: string;
  status: AgentStatus;
}

export interface AgentTriggers {
  endpoint: EndpointTrigger;
  cron: CronTrigger;
  agent: AgentChainTrigger & { target: AgentTriggerTarget | null };
}

/** Triggers como são gravados (sem os dados do agente alvo). */
export interface DraftTriggers {
  endpoint: EndpointTrigger;
  cron: CronTrigger;
  agent: AgentChainTrigger;
}

/** O que o trigger "Agent" de um agente pede ao fim de uma Run. */
export interface AgentChainConfig {
  agentId: string;
  status: AgentStatus;
  enabled: boolean;
  targetAgentId: string | null;
}

/**
 * Motivo de um agente não poder ser executado manualmente, na ordem de
 * precedência (spec 002, RF4).
 */
export const RUNNABLE_REASONS = [
  'archived',
  'endpoint_disabled',
  'model_not_allowed',
  'provider_key_missing',
] as const;
export type RunnableReason = (typeof RUNNABLE_REASONS)[number];

export type AgentRunnable =
  { manual: true; reason: null } | { manual: false; reason: RunnableReason };

/** Agente como está gravado: identidade + configuração + versão atual. */
export interface StoredAgent {
  id: string;
  name: string;
  description: string;
  status: AgentStatus;
  /** Instruções e modelo da versão atual. */
  instructions: string;
  model: string;
  currentVersion: number;
  /** Ids das tools da versão atual. */
  tools: string[];
  /** Objetivo da versão atual ('' = a entrada da Run é o objetivo). */
  objective: string;
  /** Temperatura da versão atual; nula = padrão do provedor. */
  temperature: number | null;
  executionMode: ExecutionMode;
  /** Coleções da base de conhecimento da versão atual (spec 005). */
  knowledgeCollectionIds: string[];
  /** Exige aprovação do plano antes de executar (spec 007). */
  requiresApproval: boolean;
  currentVersionId: string;
  /** Memória do agente (spec 004); não versiona. */
  memory: { enabled: boolean };
  triggers: AgentTriggers;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
}

/** Agente completo, com o que depende do ambiente (chaves de provedor). */
export interface Agent extends StoredAgent {
  runnable: AgentRunnable;
}

/** Configuração imutável usada por uma execução. */
export interface AgentVersion {
  id: string;
  agentId: string;
  number: number;
  instructions: string;
  model: string;
  tools: string[];
  objective: string;
  temperature: number | null;
  executionMode: ExecutionMode;
  knowledgeCollectionIds: string[];
  requiresApproval: boolean;
  createdAt: Date;
  current: boolean;
}

export type AgentVersionSummary = Omit<
  AgentVersion,
  'instructions' | 'objective'
>;

export interface AgentVersionPage {
  items: AgentVersionSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface PageQuery {
  limit: number;
  offset: number;
}

/** Mudança num agente, para quem precisa reagir (ex.: o agendador de crons). */
export interface AgentChange {
  agentId: string;
  kind: 'created' | 'updated' | 'archived';
}

/** Agenda de um agente ativo com cron ligado (o agendador cria um job por agenda). */
export interface CronSchedule {
  agentId: string;
  expression: string;
  timezone: string;
}

export interface TriggersInput {
  endpoint?: { enabled?: boolean };
  cron?: { enabled?: boolean; expression?: string; timezone?: string };
  agent?: { enabled?: boolean; targetAgentId?: string | null };
}

export interface CreateAgentInput {
  name: string;
  description?: string;
  instructions: string;
  model: string;
  tools?: string[];
  objective?: string;
  /** Nula volta ao padrão do provedor. */
  temperature?: number | null;
  executionMode?: ExecutionMode;
  /** Coleções lidas por `knowledge_search` (spec 005). */
  knowledgeCollectionIds?: string[];
  /** Exige aprovação do plano antes de executar (spec 007). */
  requiresApproval?: boolean;
  triggers?: TriggersInput;
  memory?: { enabled?: boolean };
}

export type UpdateAgentInput = Partial<CreateAgentInput>;

/** Estado resolvido (com padrões aplicados) pronto para ser validado e gravado. */
export interface AgentDraft {
  name: string;
  description: string;
  instructions: string;
  model: string;
  tools: string[];
  objective: string;
  temperature: number | null;
  executionMode: ExecutionMode;
  knowledgeCollectionIds: string[];
  requiresApproval: boolean;
  triggers: DraftTriggers;
  memory: { enabled: boolean };
}

export interface ListAgentsQuery {
  status: AgentStatusFilter;
  limit: number;
  offset: number;
}

export interface StoredAgentPage {
  items: StoredAgent[];
  total: number;
  limit: number;
  offset: number;
}

export interface AgentPage {
  items: Agent[];
  total: number;
  limit: number;
  offset: number;
}
