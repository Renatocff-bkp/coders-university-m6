// Schema Drizzle da API. Declare as tabelas aqui e gere a migration com
// `bun run db:generate` (saída em /migrations, na raiz do monorepo).
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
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
    instructions: text('instructions').notNull(),
    model: text('model').notNull(),
    endpointEnabled: boolean('endpoint_enabled').notNull().default(true),
    cronEnabled: boolean('cron_enabled').notNull().default(false),
    cronExpression: text('cron_expression'),
    cronTimezone: text('cron_timezone').notNull().default('UTC'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('agent_configs_agent_id_unique').on(table.agentId),
    check(
      'agent_configs_cron_expression_required',
      sql`${table.cronEnabled} = false OR ${table.cronExpression} IS NOT NULL`,
    ),
  ],
);

export type AgentRow = typeof agents.$inferSelect;
export type AgentConfigRow = typeof agentConfigs.$inferSelect;
