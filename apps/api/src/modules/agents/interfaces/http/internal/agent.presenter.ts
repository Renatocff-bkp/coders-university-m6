import type {
  Agent,
  AgentPage,
  AgentVersion,
  AgentVersionPage,
} from '../../../agent.types.js';
import type {
  AgentPageResponse,
  AgentResponse,
  AgentVersionPageResponse,
  AgentVersionResponse,
} from './dto/agent-response.dto.js';

export function presentAgent(agent: Agent): AgentResponse {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
    status: agent.status,
    instructions: agent.instructions,
    model: agent.model,
    currentVersion: agent.currentVersion,
    tools: [...agent.tools],
    objective: agent.objective,
    temperature: agent.temperature,
    executionMode: agent.executionMode,
    knowledgeCollectionIds: [...agent.knowledgeCollectionIds],
    requiresApproval: agent.requiresApproval,
    runnable: { manual: agent.runnable.manual, reason: agent.runnable.reason },
    memory: { enabled: agent.memory.enabled },
    triggers: {
      endpoint: { enabled: agent.triggers.endpoint.enabled },
      cron: {
        enabled: agent.triggers.cron.enabled,
        expression: agent.triggers.cron.expression,
        timezone: agent.triggers.cron.timezone,
      },
      agent: {
        enabled: agent.triggers.agent.enabled,
        targetAgentId: agent.triggers.agent.targetAgentId,
        target: agent.triggers.agent.target
          ? { ...agent.triggers.agent.target }
          : null,
      },
    },
    createdAt: agent.createdAt.toISOString(),
    updatedAt: agent.updatedAt.toISOString(),
    archivedAt: agent.archivedAt?.toISOString() ?? null,
  };
}

export function presentAgentPage(page: AgentPage): AgentPageResponse {
  return {
    items: page.items.map(presentAgent),
    total: page.total,
    limit: page.limit,
    offset: page.offset,
  };
}

export function presentVersion(version: AgentVersion): AgentVersionResponse {
  return {
    number: version.number,
    model: version.model,
    tools: [...version.tools],
    temperature: version.temperature,
    executionMode: version.executionMode,
    knowledgeCollectionIds: [...version.knowledgeCollectionIds],
    requiresApproval: version.requiresApproval,
    instructions: version.instructions,
    objective: version.objective,
    createdAt: version.createdAt.toISOString(),
    current: version.current,
  };
}

export function presentVersionPage(
  page: AgentVersionPage,
): AgentVersionPageResponse {
  return {
    items: page.items.map((version) => ({
      number: version.number,
      model: version.model,
      tools: [...version.tools],
      temperature: version.temperature,
      executionMode: version.executionMode,
      knowledgeCollectionIds: [...version.knowledgeCollectionIds],
      requiresApproval: version.requiresApproval,
      createdAt: version.createdAt.toISOString(),
      current: version.current,
    })),
    total: page.total,
    limit: page.limit,
    offset: page.offset,
  };
}
