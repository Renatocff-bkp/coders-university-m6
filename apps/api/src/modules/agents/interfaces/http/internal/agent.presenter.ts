import type { Agent, AgentPage } from '../../../agent.types.js';
import type {
  AgentPageResponse,
  AgentResponse,
} from './dto/agent-response.dto.js';

export function presentAgent(agent: Agent): AgentResponse {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
    status: agent.status,
    instructions: agent.instructions,
    model: agent.model,
    triggers: {
      endpoint: { enabled: agent.triggers.endpoint.enabled },
      cron: {
        enabled: agent.triggers.cron.enabled,
        expression: agent.triggers.cron.expression,
        timezone: agent.triggers.cron.timezone,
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
