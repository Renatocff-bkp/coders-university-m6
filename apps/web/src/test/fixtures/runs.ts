// Fixtures de execuções e versões (contrato da spec 002). Compartilhadas pelos
// testes de componente (MSW) e pelos E2E (Playwright `page.route`).
import type { Agent, AgentVersion } from '../../features/agents/types';
import type {
  Run,
  RunStep,
  RunQuestion,
  RunSummary,
  RunTransition,
} from '../../features/runs/types';
import { BASE_DATE, fixtureId, scheduledAgent } from './agents';

/** Preços (USD por 1M tokens) iguais aos da API, para o custo simulado. */
const PRICING: Record<string, [number, number]> = {
  'anthropic/claude-opus-5-5': [4, 20],
  'anthropic/claude-sonnet-5-5': [2, 10],
  'anthropic/claude-haiku-5-5': [0.1, 0.5],
  'openai/gpt-5.6-sol': [5, 30],
  'openai/gpt-5.6-terra': [2, 12],
  'openai/gpt-5.6-luna': [0.2, 1.2],
  'openai/gpt-5.5': [5, 30],
  'openai/gpt-5.4-mini': [0.75, 4.5],
};

export function costOf(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number | null {
  const price = PRICING[model];
  if (!price) return null;
  const cost = (inputTokens * price[0] + outputTokens * price[1]) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export const MOCK_OUTPUT =
  'Resumo dos pull requests abertos:\n\n1. #42 — Ajusta o cálculo de frete. Risco baixo.\n2. #43 — Troca o cliente HTTP. Faltam testes de timeout.';

export const AUTH_ERROR = 'O provedor recusou a chave configurada.';

let sequence = 0;

export function makeRun(agent: Agent, overrides: Partial<Run> = {}): Run {
  sequence += 1;
  const createdAt = overrides.createdAt ?? BASE_DATE;
  const inputTokens = 1200;
  const outputTokens = 350;
  const base: Run = {
    id: fixtureId(20_000 + sequence),
    agentId: agent.id,
    status: 'succeeded',
    trigger: 'manual',
    version: agent.currentVersion,
    error: null,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    costUsd: costOf(agent.model, inputTokens, outputTokens),
    durationMs: 4_820,
    scheduledFor: null,
    parentRunId: null,
    chainDepth: 0,
    createdAt,
    startedAt: createdAt,
    finishedAt: createdAt,
    input: 'Execute sua tarefa conforme as suas instruções.',
    output: MOCK_OUTPUT,
    finishReason: 'stop',
    model: agent.model,
    agent: { id: agent.id, name: agent.name },
    steps: loopSteps(MOCK_OUTPUT, inputTokens, outputTokens),
    ...completedLoop('Execute sua tarefa conforme as suas instruções.'),
    questions: [],
    approvals: [],
    parentRun: null,
    handoffs: [],
    notes: {},
    memoriesSaved: [],
  };
  return { ...base, ...overrides };
}

/** Perguntas abertas de uma Run que espera o usuário (rodada 1). */
export const OPEN_QUESTIONS: RunQuestion[] = [
  {
    round: 1,
    index: 0,
    question: 'Qual banco de dados o script deve usar?',
    options: ['PostgreSQL', 'MySQL', 'SQLite'],
    answer: null,
    answeredAt: null,
  },
  {
    round: 1,
    index: 1,
    question: 'Qual o nome da tabela principal?',
    options: [],
    answer: null,
    answeredAt: null,
  },
];

/** Run pausada: o agente perguntou e espera a resposta na tela. */
export function makeWaitingRun(
  agent: Agent,
  overrides: Partial<Run> = {},
): Run {
  return makeRun(agent, {
    status: 'waiting_input',
    output: null,
    finishReason: null,
    finishedAt: null,
    durationMs: null,
    loop: {
      state: 'waiting_user',
      objective: 'Gerar o script SQL',
      goalStatus: 'in_progress',
      progress: 'Falta saber o banco e a tabela.',
    },
    transitions: [],
    questions: OPEN_QUESTIONS.map((question) => ({ ...question })),
    ...overrides,
  });
}

/** Run aguardando a revisão do plano (spec 007). */
export function makeApprovalRun(
  agent: Agent,
  overrides: Partial<Run> = {},
): Run {
  return makeRun(agent, {
    status: 'waiting_approval',
    output: null,
    finishReason: 'needs_approval',
    finishedAt: null,
    durationMs: null,
    loop: {
      state: 'waiting_approval',
      objective: 'Resumir os PRs abertos',
      goalStatus: 'in_progress',
      progress: 'Plano proposto.',
    },
    transitions: [],
    approvals: [
      {
        round: 1,
        summary: 'Buscar os PRs abertos e resumir por time.',
        steps: [
          { description: 'Buscar os PRs abertos hoje', tools: ['shell'] },
          { description: 'Agrupar por time e resumir', tools: [] },
        ],
        decision: null,
        feedback: null,
        decidedAt: null,
        createdAt: BASE_DATE,
      },
    ],
    ...overrides,
  });
}

/** Passos de uma Run pelo loop que responde na primeira volta. */
export function loopSteps(
  answer: string,
  inputTokens: number,
  outputTokens: number,
): RunStep[] {
  return [
    {
      index: 0,
      type: 'perception',
      phase: 'perceive',
      iteration: 1,
      text: 'Volta 1 de 8. Ferramentas: nenhuma. Histórico: vazio.',
      inputTokens: null,
      outputTokens: null,
      finishReason: null,
    },
    {
      index: 1,
      type: 'model',
      phase: 'reason',
      iteration: 1,
      text: `Resposta final: ${answer}`,
      inputTokens,
      outputTokens,
      finishReason: 'stop',
    },
  ];
}

/** Estado final e transições de uma execução que respondeu na primeira volta. */
export function completedLoop(
  objective: string,
): Pick<Run, 'loop' | 'transitions'> {
  const transition = (
    index: number,
    from: RunTransition['from'],
    to: RunTransition['to'],
    event: RunTransition['event'],
    reason: string,
  ): RunTransition => ({ index, from, to, event, iteration: 1, reason });
  return {
    loop: {
      state: 'completed',
      objective,
      goalStatus: 'achieved',
      progress: 'Resumo entregue com os pontos principais.',
    },
    transitions: [
      transition(
        0,
        'idle',
        'perceiving',
        'start',
        'Início: perceber a tarefa e o objetivo.',
      ),
      transition(
        1,
        'perceiving',
        'reasoning',
        'perceived',
        'Percepção pronta: decidir o próximo passo.',
      ),
      transition(
        2,
        'reasoning',
        'completed',
        'answered',
        'Objetivo alcançado: resposta final.',
      ),
    ],
  };
}

export function toSummary(run: Run): RunSummary {
  const {
    input,
    output,
    finishReason: _finishReason,
    totalTokens: _totalTokens,
    model: _model,
    agent: _agent,
    steps: _steps,
    ...rest
  } = run;
  return {
    ...rest,
    inputPreview: preview(input),
    outputPreview: output === null ? null : preview(output),
  };
}

/** Igual ao da API: espaços colapsados, quebras mantidas, até 160. */
function preview(text: string): string {
  const flat = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return flat.length > 160 ? `${flat.slice(0, 159)}…` : flat;
}

/** Histórico do "Resumidor de PRs": uma por cron, uma manual e uma falha. */
export const scheduledAgentRuns: Run[] = [
  makeRun(scheduledAgent, {
    id: fixtureId(20_001),
    trigger: 'cron',
    scheduledFor: '2026-12-01T12:00:00.000Z',
    createdAt: '2026-12-01T12:00:00.000Z',
    input: 'Execução agendada de 01/12/2026 09:00 (America/Sao_Paulo).',
  }),
  makeRun(scheduledAgent, {
    id: fixtureId(20_002),
    status: 'failed',
    error: AUTH_ERROR,
    output: null,
    finishReason: null,
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
    costUsd: null,
    durationMs: 812,
    steps: [],
    loop: null,
    transitions: [],
    version: 2,
    createdAt: '2026-11-30T15:10:00.000Z',
    input: 'Resuma só os PRs do time de pagamentos.',
  }),
].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** v1..vN de um agente; a última tem as instruções e o modelo atuais. */
export function versionsOf(agent: Agent): AgentVersion[] {
  return Array.from({ length: agent.currentVersion }, (_, index) => {
    const number = index + 1;
    const current = number === agent.currentVersion;
    return {
      number,
      model: current ? agent.model : 'anthropic/claude-haiku-5-5',
      tools: current ? [...agent.tools] : [],
      objective: current ? agent.objective : '',
      temperature: current ? agent.temperature : null,
      executionMode: current ? agent.executionMode : 'loop',
      knowledgeCollectionIds: current ? [...agent.knowledgeCollectionIds] : [],
      requiresApproval: current ? agent.requiresApproval : false,
      instructions: current
        ? agent.instructions
        : `Instruções da versão ${number}: resuma os pull requests abertos em português.`,
      createdAt: new Date(
        Date.parse(BASE_DATE) - (agent.currentVersion - number) * 86_400_000,
      ).toISOString(),
      current,
    };
  });
}
