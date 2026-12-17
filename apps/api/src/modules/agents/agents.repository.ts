import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, max, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import {
  DATABASE,
  type Database,
} from '../../shared/database/database.module.js';
import {
  agentConfigs,
  agents,
  agentVersions,
  type AgentConfigRow,
  type AgentRow,
  type AgentVersionRow,
} from '../../shared/database/schema.js';
import { AgentNameConflictError } from './agent.errors.js';
import { createsNewVersion } from './agent.rules.js';
import type {
  AgentDraft,
  AgentTriggerTarget,
  AgentVersion,
  AgentVersionPage,
  CronSchedule,
  ListAgentsQuery,
  PageQuery,
  StoredAgent,
  StoredAgentPage,
} from './agent.types.js';

const ACTIVE_NAME_UNIQUE = 'agents_active_name_unique';
const UNIQUE_VIOLATION = '23505';

/** O agente alvo do trigger "Agent", no join com `agents`. */
const targetAgents = alias(agents, 'target_agent');

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

@Injectable()
export class AgentsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Cria o agente, a v1 e a configuração apontando para ela, numa transação. */
  async create(draft: AgentDraft): Promise<StoredAgent> {
    return this.translateErrors(() =>
      this.db.transaction(async (tx) => {
        const [agent] = await tx
          .insert(agents)
          .values({ name: draft.name, description: draft.description })
          .returning();
        const [version] = await tx
          .insert(agentVersions)
          .values({
            agentId: agent.id,
            number: 1,
            instructions: draft.instructions,
            model: draft.model,
            tools: draft.tools,
            objective: draft.objective,
            temperature: draft.temperature,
            executionMode: draft.executionMode,
            knowledgeCollectionIds: draft.knowledgeCollectionIds,
            requiresApproval: draft.requiresApproval,
          })
          .returning();
        const [config] = await tx
          .insert(agentConfigs)
          .values({
            agentId: agent.id,
            currentVersionId: version.id,
            ...toTriggerColumns(draft),
          })
          .returning();
        const target = await this.findTarget(tx, config.agentTriggerTargetId);
        return toAgent(agent, config, version, target);
      }),
    );
  }

  async findById(id: string): Promise<StoredAgent | null> {
    const [row] = await this.selectAgents(this.db)
      .where(eq(agents.id, id))
      .limit(1);
    return row ? toAgent(row.agent, row.config, row.version, row.target) : null;
  }

  async list(query: ListAgentsQuery): Promise<StoredAgentPage> {
    const where: SQL | undefined =
      query.status === 'all' ? undefined : eq(agents.status, query.status);

    const [rows, [{ total }]] = await Promise.all([
      this.selectAgents(this.db)
        .where(where)
        .orderBy(desc(agents.createdAt), desc(agents.id))
        .limit(query.limit)
        .offset(query.offset),
      this.db.select({ total: count() }).from(agents).where(where),
    ]);

    return {
      items: rows.map((row) =>
        toAgent(row.agent, row.config, row.version, row.target),
      ),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  /**
   * Atualiza um agente ativo. Devolve `null` se ele não existe ou não está
   * ativo. A linha do agente fica travada (`FOR UPDATE`) durante a transação:
   * edições concorrentes viram uma fila, então a decisão de versionar e o
   * número `max + 1` usam sempre a versão atual de verdade (spec 002, RF2).
   */
  async update(id: string, draft: AgentDraft): Promise<StoredAgent | null> {
    return this.translateErrors(() =>
      this.db.transaction(async (tx) => {
        const [locked] = await tx
          .select({ id: agents.id })
          .from(agents)
          .where(and(eq(agents.id, id), eq(agents.status, 'active')))
          .for('update');
        if (!locked) {
          return null;
        }
        const [current] = await this.selectAgents(tx).where(eq(agents.id, id));

        let versionId = current.version.id;
        if (createsNewVersion(current.version, draft)) {
          versionId = await this.insertNextVersion(tx, id, draft);
        }

        const now = new Date();
        await tx
          .update(agents)
          .set({
            name: draft.name,
            description: draft.description,
            updatedAt: now,
          })
          .where(eq(agents.id, id));
        await tx
          .update(agentConfigs)
          .set({
            ...toTriggerColumns(draft),
            currentVersionId: versionId,
            updatedAt: now,
          })
          .where(eq(agentConfigs.agentId, id));

        const [row] = await this.selectAgents(tx).where(eq(agents.id, id));
        return toAgent(row.agent, row.config, row.version, row.target);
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

  /**
   * Agendas dos agentes ativos com cron ligado. Com `agentId`, só a desse
   * agente (lista vazia se ele não tem mais agenda).
   */
  async listCronSchedules(agentId?: string): Promise<CronSchedule[]> {
    const rows = await this.db
      .select({
        agentId: agentConfigs.agentId,
        expression: agentConfigs.cronExpression,
        timezone: agentConfigs.cronTimezone,
      })
      .from(agentConfigs)
      .innerJoin(agents, eq(agents.id, agentConfigs.agentId))
      .where(
        and(
          eq(agentConfigs.cronEnabled, true),
          eq(agents.status, 'active'),
          agentId ? eq(agentConfigs.agentId, agentId) : undefined,
        ),
      );
    return rows.flatMap((row) =>
      row.expression === null ? [] : [{ ...row, expression: row.expression }],
    );
  }

  /** Versões do agente, da mais nova para a mais antiga. */
  async listVersions(
    agentId: string,
    page: PageQuery,
  ): Promise<AgentVersionPage> {
    const where = eq(agentVersions.agentId, agentId);
    const [rows, [{ total }]] = await Promise.all([
      this.selectVersions()
        .where(where)
        .orderBy(desc(agentVersions.number))
        .limit(page.limit)
        .offset(page.offset),
      this.db.select({ total: count() }).from(agentVersions).where(where),
    ]);
    return {
      items: rows.map(({ version, currentVersionId }) => {
        const full = toVersion(version, currentVersionId);
        return {
          id: full.id,
          agentId: full.agentId,
          number: full.number,
          model: full.model,
          tools: full.tools,
          temperature: full.temperature,
          executionMode: full.executionMode,
          knowledgeCollectionIds: full.knowledgeCollectionIds,
          requiresApproval: full.requiresApproval,
          createdAt: full.createdAt,
          current: full.current,
        };
      }),
      total,
      limit: page.limit,
      offset: page.offset,
    };
  }

  async findVersion(
    agentId: string,
    number: number,
  ): Promise<AgentVersion | null> {
    const [row] = await this.selectVersions()
      .where(
        and(
          eq(agentVersions.agentId, agentId),
          eq(agentVersions.number, number),
        ),
      )
      .limit(1);
    return row ? toVersion(row.version, row.currentVersionId) : null;
  }

  private selectAgents(db: Database | Tx) {
    return db
      .select({
        agent: agents,
        config: agentConfigs,
        version: agentVersions,
        target: {
          id: targetAgents.id,
          name: targetAgents.name,
          status: targetAgents.status,
        },
      })
      .from(agents)
      .innerJoin(agentConfigs, eq(agentConfigs.agentId, agents.id))
      .innerJoin(
        agentVersions,
        eq(agentVersions.id, agentConfigs.currentVersionId),
      )
      .leftJoin(
        targetAgents,
        eq(targetAgents.id, agentConfigs.agentTriggerTargetId),
      );
  }

  private async findTarget(
    db: Database | Tx,
    id: string | null,
  ): Promise<AgentTriggerTarget | null> {
    if (id === null) {
      return null;
    }
    const [row] = await db
      .select({ id: agents.id, name: agents.name, status: agents.status })
      .from(agents)
      .where(eq(agents.id, id))
      .limit(1);
    return row ?? null;
  }

  private selectVersions() {
    return this.db
      .select({
        version: agentVersions,
        currentVersionId: agentConfigs.currentVersionId,
      })
      .from(agentVersions)
      .innerJoin(agentConfigs, eq(agentConfigs.agentId, agentVersions.agentId));
  }

  private async insertNextVersion(
    tx: Tx,
    agentId: string,
    draft: AgentDraft,
  ): Promise<string> {
    const [{ last }] = await tx
      .select({ last: max(agentVersions.number) })
      .from(agentVersions)
      .where(eq(agentVersions.agentId, agentId));
    const [version] = await tx
      .insert(agentVersions)
      .values({
        agentId,
        number: (last ?? 0) + 1,
        instructions: draft.instructions,
        model: draft.model,
        tools: draft.tools,
        objective: draft.objective,
        temperature: draft.temperature,
        executionMode: draft.executionMode,
        knowledgeCollectionIds: draft.knowledgeCollectionIds,
        requiresApproval: draft.requiresApproval,
      })
      .returning({ id: agentVersions.id });
    return version.id;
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

function toTriggerColumns(draft: AgentDraft) {
  return {
    endpointEnabled: draft.triggers.endpoint.enabled,
    cronEnabled: draft.triggers.cron.enabled,
    cronExpression: draft.triggers.cron.expression,
    cronTimezone: draft.triggers.cron.timezone,
    agentTriggerEnabled: draft.triggers.agent.enabled,
    agentTriggerTargetId: draft.triggers.agent.targetAgentId,
    memoryEnabled: draft.memory.enabled,
  };
}

function toAgent(
  agent: AgentRow,
  config: AgentConfigRow,
  version: AgentVersionRow,
  target: AgentTriggerTarget | null,
): StoredAgent {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
    status: agent.status,
    instructions: version.instructions,
    model: version.model,
    currentVersion: version.number,
    tools: version.tools,
    objective: version.objective,
    temperature: version.temperature,
    executionMode: version.executionMode,
    knowledgeCollectionIds: version.knowledgeCollectionIds,
    requiresApproval: version.requiresApproval,
    currentVersionId: version.id,
    memory: { enabled: config.memoryEnabled },
    triggers: {
      endpoint: { enabled: config.endpointEnabled },
      cron: {
        enabled: config.cronEnabled,
        expression: config.cronExpression,
        timezone: config.cronTimezone,
      },
      agent: {
        enabled: config.agentTriggerEnabled,
        targetAgentId: config.agentTriggerTargetId,
        target: target?.id ? target : null,
      },
    },
    createdAt: agent.createdAt,
    updatedAt:
      config.updatedAt > agent.updatedAt ? config.updatedAt : agent.updatedAt,
    archivedAt: agent.archivedAt,
  };
}

function toVersion(
  version: AgentVersionRow,
  currentVersionId: string,
): AgentVersion {
  return {
    id: version.id,
    agentId: version.agentId,
    number: version.number,
    instructions: version.instructions,
    model: version.model,
    tools: version.tools,
    objective: version.objective,
    temperature: version.temperature,
    executionMode: version.executionMode,
    knowledgeCollectionIds: version.knowledgeCollectionIds,
    requiresApproval: version.requiresApproval,
    createdAt: version.createdAt,
    current: version.id === currentVersionId,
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
