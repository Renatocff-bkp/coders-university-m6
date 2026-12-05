import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, type SQL } from 'drizzle-orm';

import {
  DATABASE,
  type Database,
} from '../../shared/database/database.module.js';
import {
  agentConfigs,
  agents,
  type AgentConfigRow,
  type AgentRow,
} from '../../shared/database/schema.js';
import { AgentNameConflictError } from './agent.errors.js';
import type {
  Agent,
  AgentDraft,
  AgentPage,
  ListAgentsQuery,
} from './agent.types.js';

const ACTIVE_NAME_UNIQUE = 'agents_active_name_unique';
const UNIQUE_VIOLATION = '23505';

@Injectable()
export class AgentsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(draft: AgentDraft): Promise<Agent> {
    return this.translateErrors(() =>
      this.db.transaction(async (tx) => {
        const [agent] = await tx
          .insert(agents)
          .values({ name: draft.name, description: draft.description })
          .returning();
        const [config] = await tx
          .insert(agentConfigs)
          .values({ agentId: agent.id, ...toConfigColumns(draft) })
          .returning();
        return toAgent(agent, config);
      }),
    );
  }

  async findById(id: string): Promise<Agent | null> {
    const [row] = await this.db
      .select({ agent: agents, config: agentConfigs })
      .from(agents)
      .innerJoin(agentConfigs, eq(agentConfigs.agentId, agents.id))
      .where(eq(agents.id, id))
      .limit(1);
    return row ? toAgent(row.agent, row.config) : null;
  }

  async list(query: ListAgentsQuery): Promise<AgentPage> {
    const where: SQL | undefined =
      query.status === 'all' ? undefined : eq(agents.status, query.status);

    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select({ agent: agents, config: agentConfigs })
        .from(agents)
        .innerJoin(agentConfigs, eq(agentConfigs.agentId, agents.id))
        .where(where)
        .orderBy(desc(agents.createdAt), desc(agents.id))
        .limit(query.limit)
        .offset(query.offset),
      this.db.select({ total: count() }).from(agents).where(where),
    ]);

    return {
      items: rows.map((row) => toAgent(row.agent, row.config)),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  /** Atualiza um agente ativo. Devolve `null` se ele não existe ou não está ativo. */
  async update(id: string, draft: AgentDraft): Promise<Agent | null> {
    return this.translateErrors(() =>
      this.db.transaction(async (tx) => {
        const now = new Date();
        const [agent] = await tx
          .update(agents)
          .set({
            name: draft.name,
            description: draft.description,
            updatedAt: now,
          })
          .where(and(eq(agents.id, id), eq(agents.status, 'active')))
          .returning();
        if (!agent) {
          return null;
        }
        const [config] = await tx
          .update(agentConfigs)
          .set({ ...toConfigColumns(draft), updatedAt: now })
          .where(eq(agentConfigs.agentId, id))
          .returning();
        return toAgent(agent, config);
      }),
    );
  }

  /** Arquiva um agente ativo. Não altera `agent_configs`. */
  async archive(id: string): Promise<void> {
    const now = new Date();
    await this.db
      .update(agents)
      .set({ status: 'archived', archivedAt: now, updatedAt: now })
      .where(and(eq(agents.id, id), eq(agents.status, 'active')));
  }

  private async translateErrors<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (isUniqueViolation(error, ACTIVE_NAME_UNIQUE)) {
        throw new AgentNameConflictError();
      }
      throw error;
    }
  }
}

function toConfigColumns(draft: AgentDraft) {
  return {
    instructions: draft.instructions,
    model: draft.model,
    endpointEnabled: draft.triggers.endpoint.enabled,
    cronEnabled: draft.triggers.cron.enabled,
    cronExpression: draft.triggers.cron.expression,
    cronTimezone: draft.triggers.cron.timezone,
  };
}

function toAgent(agent: AgentRow, config: AgentConfigRow): Agent {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
    status: agent.status,
    instructions: config.instructions,
    model: config.model,
    triggers: {
      endpoint: { enabled: config.endpointEnabled },
      cron: {
        enabled: config.cronEnabled,
        expression: config.cronExpression,
        timezone: config.cronTimezone,
      },
    },
    createdAt: agent.createdAt,
    updatedAt:
      config.updatedAt > agent.updatedAt ? config.updatedAt : agent.updatedAt,
    archivedAt: agent.archivedAt,
  };
}

/** O Drizzle embrulha o erro do `pg` em `cause`; percorre a cadeia. */
function isUniqueViolation(error: unknown, constraint: string): boolean {
  let current: unknown = error;
  while (current instanceof Error || isRecord(current)) {
    const candidate = current as { code?: unknown; constraint?: unknown };
    if (
      candidate.code === UNIQUE_VIOLATION &&
      candidate.constraint === constraint
    ) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
