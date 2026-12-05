// Tipos de domínio do contexto de agentes. Independentes de HTTP, DTOs e banco.

export const AGENT_STATUSES = ['active', 'archived'] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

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

export interface AgentTriggers {
  endpoint: EndpointTrigger;
  cron: CronTrigger;
}

/** Agente completo: identidade + configuração (1:1). */
export interface Agent {
  id: string;
  name: string;
  description: string;
  status: AgentStatus;
  instructions: string;
  model: string;
  triggers: AgentTriggers;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
}

export interface TriggersInput {
  endpoint?: { enabled?: boolean };
  cron?: { enabled?: boolean; expression?: string; timezone?: string };
}

export interface CreateAgentInput {
  name: string;
  description?: string;
  instructions: string;
  model: string;
  triggers?: TriggersInput;
}

export type UpdateAgentInput = Partial<CreateAgentInput>;

/** Estado resolvido (com padrões aplicados) pronto para ser validado e gravado. */
export interface AgentDraft {
  name: string;
  description: string;
  instructions: string;
  model: string;
  triggers: AgentTriggers;
}

export interface ListAgentsQuery {
  status: AgentStatusFilter;
  limit: number;
  offset: number;
}

export interface AgentPage {
  items: Agent[];
  total: number;
  limit: number;
  offset: number;
}
