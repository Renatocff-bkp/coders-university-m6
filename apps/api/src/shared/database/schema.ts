// Schema Drizzle da API. Declare as tabelas aqui e gere a migration com
// `bun run db:generate` (saída em /migrations, na raiz do monorepo).
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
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

/** Como a versão executa: pelo loop (com tools e perguntas) ou numa chamada só. */
export const executionMode = pgEnum('execution_mode', ['loop', 'single_shot']);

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
    // Trigger "Agent": ao terminar uma Run com sucesso, dispara outro agente.
    agentTriggerEnabled: boolean('agent_trigger_enabled')
      .notNull()
      .default(false),
    // Memória (spec 004): liga as tools de memória/notas e as seções na percepção.
    memoryEnabled: boolean('memory_enabled').notNull().default(true),
    agentTriggerTargetId: uuid('agent_trigger_target_id').references(
      (): AnyPgColumn => agents.id,
      { onDelete: 'set null' },
    ),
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
    // Indexa a FK (ON DELETE SET NULL).
    index('agent_configs_agent_trigger_target_id_idx')
      .on(table.agentTriggerTargetId)
      .where(sql`${table.agentTriggerTargetId} IS NOT NULL`),
    check(
      'agent_configs_agent_trigger_target_not_self',
      sql`${table.agentTriggerTargetId} IS NULL OR ${table.agentTriggerTargetId} <> ${table.agentId}`,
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
    /** Ids das tools habilitadas (catálogo em shared/mastra/tools). */
    tools: text('tools')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** O que conta como terminado no loop; '' = a entrada da Run é o objetivo. */
    objective: text('objective').notNull().default(''),
    /** Temperatura do modelo (0 a 2); nula = padrão do provedor. */
    temperature: numeric('temperature', {
      precision: 3,
      scale: 2,
      mode: 'number',
    }),
    executionMode: executionMode('execution_mode').notNull().default('loop'),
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
    check(
      'agent_versions_temperature_range',
      sql`${table.temperature} IS NULL OR (${table.temperature} >= 0 AND ${table.temperature} <= 2)`,
    ),
  ],
);

export const runStatus = pgEnum('run_status', [
  'queued',
  'running',
  'waiting_input',
  'succeeded',
  'failed',
  'cancelled',
]);
export const runTrigger = pgEnum('run_trigger', ['manual', 'cron', 'agent']);
/** Fase do loop do agente que gerou o passo (src/shared/agent-loop). */
export const loopPhase = pgEnum('loop_phase', [
  'perceive',
  'reason',
  'act',
  'observe',
]);
/** Estado da máquina do loop (src/shared/agent-loop/loop-state-machine.ts). */
export const loopState = pgEnum('loop_state', [
  'idle',
  'perceiving',
  'reasoning',
  'acting',
  'observing',
  'waiting_user',
  'completed',
  'stopped',
  'failed',
]);
export const goalStatus = pgEnum('goal_status', [
  'pending',
  'in_progress',
  'achieved',
  'blocked',
]);
export const loopTransitionEvent = pgEnum('loop_transition_event', [
  'start',
  'iterate',
  'perceived',
  'tool_chosen',
  'answered',
  'forced_stop',
  'acted',
  'asked',
  'resumed',
  'error',
]);
export const runStepType = pgEnum('run_step_type', [
  'perception',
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
    // Trigger "agent": a Run que disparou esta e a profundidade da cadeia.
    parentRunId: uuid('parent_run_id').references((): AnyPgColumn => runs.id, {
      onDelete: 'set null',
    }),
    chainDepth: integer('chain_depth').notNull().default(0),
    // Loop do agente: estado atual (ao vivo durante a execução), objetivo e
    // andamento. Nulos em Runs anteriores ao loop ou que ainda não começaram.
    loopState: loopState('loop_state'),
    objective: text('objective'),
    goalStatus: goalStatus('goal_status'),
    goalProgress: text('goal_progress'),
    // Memória de curto prazo (spec 004): notas da execução (chave → valor).
    // Só esta Run as lê; ficam gravadas para a web e para auditoria.
    notes: jsonb('notes')
      .$type<Record<string, string>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    // Pausa para perguntas: o que o loop precisa para continuar (JSON opaco).
    loopCheckpoint: jsonb('loop_checkpoint'),
    // Quando entrou na fila pela última vez (criação ou retomada): a varredura
    // de órfãs usa este campo, não `created_at`.
    queuedAt: timestamp('queued_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    // Pulso da instância que executa (fila ou rodando): sem pulso recente, a
    // varredura encerra a Run como órfã (processo morto sem desligar).
    heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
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
    index('runs_parent_run_id_idx')
      .on(table.parentRunId)
      .where(sql`${table.parentRunId} IS NOT NULL`),
    check('runs_chain_depth_non_negative', sql`${table.chainDepth} >= 0`),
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
    // Loop do agente: volta (a partir de 1) e fase. Nulos em passos antigos.
    iteration: integer('iteration'),
    phase: loopPhase('phase'),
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

/** Transição da máquina de estados do loop numa execução. */
export const runTransitions = pgTable(
  'run_transitions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    index: integer('index').notNull(),
    fromState: loopState('from_state').notNull(),
    toState: loopState('to_state').notNull(),
    event: loopTransitionEvent('event').notNull(),
    iteration: integer('iteration').notNull(),
    reason: text('reason').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('run_transitions_run_id_index_unique').on(
      table.runId,
      table.index,
    ),
  ],
);

/** Pergunta do agente ao usuário numa Run pausada, e a resposta. */
export const runQuestions = pgTable(
  'run_questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    round: integer('round').notNull(),
    index: integer('index').notNull(),
    question: text('question').notNull(),
    options: text('options')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    answer: text('answer'),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('run_questions_run_id_round_index_unique').on(
      table.runId,
      table.round,
      table.index,
    ),
  ],
);

const tsvector = customType<{ data: string }>({
  dataType: () => 'tsvector',
});

/** Memória de longo prazo de um agente (spec 004), vale para todas as versões. */
export const agentMemories = pgTable(
  'agent_memories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    // Chave de deduplicação: mesmo texto, sem caixa e sem espaços nas pontas.
    contentKey: text('content_key').generatedAlwaysAs(
      sql`lower(btrim(content))`,
    ),
    // Busca textual (stemming em português) para `memory_search`.
    search: tsvector('search').generatedAlwaysAs(
      sql`to_tsvector('portuguese', content)`,
    ),
    sourceRunId: uuid('source_run_id').references(() => runs.id, {
      onDelete: 'set null',
    }),
    sourceVersionId: uuid('source_version_id').references(
      () => agentVersions.id,
      { onDelete: 'set null' },
    ),
    ...timestamps,
  },
  (table) => [
    index('agent_memories_agent_id_created_at_idx').on(
      table.agentId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    uniqueIndex('agent_memories_agent_id_content_key_unique').on(
      table.agentId,
      table.contentKey,
    ),
    index('agent_memories_search_idx').using('gin', table.search),
    index('agent_memories_source_run_id_idx')
      .on(table.sourceRunId)
      .where(sql`${table.sourceRunId} IS NOT NULL`),
    index('agent_memories_source_version_id_idx')
      .on(table.sourceVersionId)
      .where(sql`${table.sourceVersionId} IS NOT NULL`),
    check(
      'agent_memories_content_length',
      sql`char_length(${table.content}) BETWEEN 1 AND 1000`,
    ),
  ],
);

export type AgentRow = typeof agents.$inferSelect;
export type AgentConfigRow = typeof agentConfigs.$inferSelect;
export type AgentVersionRow = typeof agentVersions.$inferSelect;
export type RunRow = typeof runs.$inferSelect;
export type RunStepRow = typeof runSteps.$inferSelect;
export type RunTransitionRow = typeof runTransitions.$inferSelect;
export type RunQuestionRow = typeof runQuestions.$inferSelect;
export type AgentMemoryRow = typeof agentMemories.$inferSelect;
