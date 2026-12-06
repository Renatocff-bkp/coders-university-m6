// Schema Drizzle da API. Declare as tabelas aqui e gere a migration com
// `bun run db:generate` (saída em /migrations, na raiz do monorepo).
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const agentStatus = pgEnum('agent_status', ['active', 'archived']);

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const agents = pgTable(
  'agents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    status: agentStatus('status').notNull().default('active'),
    ...timestamps,
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('agents_active_name_unique')
      .on(sql`lower(${table.name})`)
      .where(sql`${table.status} = 'active'`),
    index('agents_status_created_at_idx').on(
      table.status,
      table.createdAt.desc(),
    ),
  ],
);

export const agentConfigs = pgTable(
  'agent_configs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    // Versão atual (instruções + modelo). As versões são imutáveis (spec 002).
    currentVersionId: uuid('current_version_id')
      .notNull()
      .references((): AnyPgColumn => agentVersions.id),
    endpointEnabled: boolean('endpoint_enabled').notNull().default(true),
    cronEnabled: boolean('cron_enabled').notNull().default(false),
    cronExpression: text('cron_expression'),
    cronTimezone: text('cron_timezone').notNull().default('UTC'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('agent_configs_agent_id_unique').on(table.agentId),
    // Uma versão é atual de no máximo uma config; também indexa a FK.
    uniqueIndex('agent_configs_current_version_id_unique').on(
      table.currentVersionId,
    ),
    // O agendador carrega só os agentes com cron ligado.
    index('agent_configs_cron_enabled_idx')
      .on(table.agentId)
      .where(sql`${table.cronEnabled}`),
    check(
      'agent_configs_cron_expression_required',
      sql`${table.cronEnabled} = false OR ${table.cronExpression} IS NOT NULL`,
    ),
  ],
);

/** Configuração imutável de um agente (instruções + modelo). Spec 002. */
export const agentVersions = pgTable(
  'agent_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    instructions: text('instructions').notNull(),
    model: text('model').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Também serve de índice da FK e da listagem (number desc).
    uniqueIndex('agent_versions_agent_id_number_unique').on(
      table.agentId,
      table.number,
    ),
    check('agent_versions_number_positive', sql`${table.number} >= 1`),
  ],
);

export const runStatus = pgEnum('run_status', [
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
]);
export const runTrigger = pgEnum('run_trigger', ['manual', 'cron']);
export const runStepType = pgEnum('run_step_type', [
  'model',
  'tool_call',
  'tool_result',
  'error',
]);

/** Uma execução de um agente com uma entrada. Spec 002. */
export const runs = pgTable(
  'runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    agentVersionId: uuid('agent_version_id')
      .notNull()
      .references(() => agentVersions.id, { onDelete: 'cascade' }),
    trigger: runTrigger('trigger').notNull(),
    status: runStatus('status').notNull().default('queued'),
    input: text('input').notNull(),
    output: text('output'),
    error: text('error'),
    finishReason: text('finish_reason'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    totalTokens: integer('total_tokens'),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6, mode: 'number' }),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
  },
  (table) => [
    // Histórico do agente (mais nova primeiro); também indexa a FK agent_id.
    index('runs_agent_id_created_at_idx').on(
      table.agentId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('runs_agent_version_id_idx').on(table.agentVersionId),
    // Dedupe dos disparos do cron entre instâncias (D5).
    uniqueIndex('runs_agent_id_scheduled_for_unique')
      .on(table.agentId, table.scheduledFor)
      .where(sql`${table.scheduledFor} IS NOT NULL`),
    // Runs ativas: "agente já tem Run ativa?" e varredura de órfãs.
    index('runs_active_idx')
      .on(table.agentId, table.status, table.createdAt)
      .where(sql`${table.status} IN ('queued', 'running')`),
    check(
      'runs_cron_scheduled_for',
      sql`(${table.trigger} = 'cron') = (${table.scheduledFor} IS NOT NULL)`,
    ),
  ],
);

/** Evento dentro de uma execução (hoje, um por passo do modelo). Spec 002. */
export const runSteps = pgTable(
  'run_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    index: integer('index').notNull(),
    type: runStepType('type').notNull(),
    text: text('text').notNull().default(''),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    finishReason: text('finish_reason'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('run_steps_run_id_index_unique').on(table.runId, table.index),
  ],
);

export type AgentRow = typeof agents.$inferSelect;
export type AgentConfigRow = typeof agentConfigs.$inferSelect;
export type AgentVersionRow = typeof agentVersions.$inferSelect;
export type RunRow = typeof runs.$inferSelect;
export type RunStepRow = typeof runSteps.$inferSelect;
