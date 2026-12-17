// Fixtures que seguem o contrato da API interna (specs 001 e 002). Compartilhadas
// pelos testes de componente (MSW) e pelos E2E (Playwright `page.route`).
import type {
  Agent,
  AgentPage,
  AgentRunnable,
} from '../../features/agents/types';
import { isKnownModel } from '../../features/agents/models';

export const BASE_DATE = '2026-12-01T12:00:00.000Z';

let sequence = 0;

/** UUID v4 determinístico a partir de um número. */
export function fixtureId(n: number): string {
  const hex = n.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

/** Trigger Agent desligado (padrão da API). */
export const NO_AGENT_TRIGGER: Agent['triggers']['agent'] = {
  enabled: false,
  targetAgentId: null,
  target: null,
};

export function makeAgent(overrides: Partial<Agent> = {}): Agent {
  sequence += 1;
  const id = overrides.id ?? fixtureId(1000 + sequence);
  const base: Agent = {
    id,
    name: `Agente ${sequence}`,
    description: 'Agente de teste.',
    status: 'active',
    instructions: 'Você é um assistente de testes.',
    objective: '',
    temperature: null,
    executionMode: 'loop',
    model: 'anthropic/claude-sonnet-5-5',
    triggers: {
      endpoint: { enabled: true },
      cron: { enabled: false, expression: null, timezone: 'UTC' },
      agent: NO_AGENT_TRIGGER,
    },
    currentVersion: 1,
    tools: [],
    knowledgeCollectionIds: [],
    requiresApproval: false,
    runnable: { manual: true, reason: null },
    memory: { enabled: true },
    createdAt: BASE_DATE,
    updatedAt: BASE_DATE,
    archivedAt: null,
  };
  const agent: Agent = {
    ...base,
    ...overrides,
    triggers: overrides.triggers ?? base.triggers,
  };
  return {
    ...agent,
    runnable: overrides.runnable ?? runnableOf(agent, ALL_PROVIDER_KEYS),
  };
}

export type ProviderKeys = Record<'anthropic' | 'openai', boolean>;

export const ALL_PROVIDER_KEYS: ProviderKeys = {
  anthropic: true,
  openai: true,
};

/** Mesmas regras e precedência da API (spec 002, RF4). */
export function runnableOf(
  agent: Pick<Agent, 'status' | 'model' | 'triggers'>,
  keys: ProviderKeys,
): AgentRunnable {
  if (agent.status === 'archived') return { manual: false, reason: 'archived' };
  if (!agent.triggers.endpoint.enabled)
    return { manual: false, reason: 'endpoint_disabled' };
  if (!isKnownModel(agent.model))
    return { manual: false, reason: 'model_not_allowed' };
  const provider = agent.model.startsWith('openai/') ? 'openai' : 'anthropic';
  if (!keys[provider]) return { manual: false, reason: 'provider_key_missing' };
  return { manual: true, reason: null };
}

/** Agente ativo com agenda em dias úteis às 9h (São Paulo). */
export const scheduledAgent = makeAgent({
  id: fixtureId(1),
  name: 'Resumidor de PRs',
  description: 'Resume pull requests abertos e aponta riscos.',
  instructions:
    'Você é um assistente que lê cada pull request aberto e escreve um resumo em português.\n\nAponte riscos, testes ausentes e mudanças de contrato.',
  model: 'anthropic/claude-sonnet-5-5',
  currentVersion: 3,
  triggers: {
    endpoint: { enabled: true },
    cron: {
      enabled: true,
      expression: '0 9 * * 1-5',
      timezone: 'America/Sao_Paulo',
    },
    agent: NO_AGENT_TRIGGER,
  },
});

/** Agente ativo sem agenda, só execução manual. */
export const manualAgent = makeAgent({
  id: fixtureId(2),
  name: 'Triagem de issues',
  description: 'Classifica issues novas por área e prioridade.',
  model: 'openai/gpt-5.6-luna',
});

/** Agente arquivado. */
export const archivedAgent = makeAgent({
  id: fixtureId(3),
  name: 'Relatório semanal antigo',
  status: 'archived',
  archivedAt: '2026-12-02T10:00:00.000Z',
});

/** Agente com modelo que saiu da lista permitida. */
export const legacyModelAgent = makeAgent({
  id: fixtureId(4),
  name: 'Agente legado',
  model: 'openai/gpt-4o',
});

/** Agente com agenda desligada, mas expressão e fuso salvos. */
export const pausedScheduleAgent = makeAgent({
  id: fixtureId(5),
  name: 'Limpeza noturna',
  triggers: {
    endpoint: { enabled: false },
    cron: {
      enabled: false,
      expression: '30 2 * * *',
      timezone: 'Europe/Lisbon',
    },
    agent: NO_AGENT_TRIGGER,
  },
});

/** Agente com instruções no limite (20.000 caracteres) e uma linha sem espaços. */
export const longInstructionsAgent = makeAgent({
  id: fixtureId(6),
  name: 'Instruções longas',
  instructions: buildLongInstructions(),
});

function buildLongInstructions(): string {
  const unbroken = 'x'.repeat(400);
  const paragraph =
    'Leia o contexto com atenção, siga as regras abaixo e responda de forma objetiva. ';
  let text = `${unbroken}\n\n`;
  while (text.length < 20_000) text += paragraph;
  return text.slice(0, 20_000);
}

/** N agentes ativos com nomes previsíveis ("Agente 01", ...). */
export function manyAgents(
  count: number,
  status: Agent['status'] = 'active',
): Agent[] {
  return Array.from({ length: count }, (_, index) =>
    makeAgent({
      id: fixtureId((status === 'active' ? 5000 : 6000) + index),
      name: `${status === 'active' ? 'Agente' : 'Arquivado'} ${String(index + 1).padStart(2, '0')}`,
      status,
      archivedAt: status === 'archived' ? BASE_DATE : null,
    }),
  );
}

export const defaultAgents: Agent[] = [
  scheduledAgent,
  manualAgent,
  archivedAgent,
  legacyModelAgent,
  pausedScheduleAgent,
  longInstructionsAgent,
];

export function pageOf(
  agents: Agent[],
  { status, limit, offset }: { status: string; limit: number; offset: number },
): AgentPage {
  const filtered =
    status === 'all' ? agents : agents.filter((a) => a.status === status);
  return {
    items: filtered.slice(offset, offset + limit),
    total: filtered.length,
    limit,
    offset,
  };
}

export const errorBodies = {
  notFound: {
    statusCode: 404,
    error: 'Not Found',
    message: 'Agente não encontrado',
  },
  nameConflict: {
    statusCode: 409,
    error: 'Conflict',
    message: 'Já existe um agente ativo com este nome',
  },
  archivedConflict: {
    statusCode: 409,
    error: 'Conflict',
    message: 'Agente arquivado não pode ser editado',
  },
  badRequest: (issues: Array<{ path: string; message: string }>) => ({
    statusCode: 400,
    error: 'Bad Request',
    message: issues.map((issue) => issue.message),
    issues,
  }),
};
