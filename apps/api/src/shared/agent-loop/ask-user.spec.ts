import { AgentLoop } from './agent-loop.js';
import type {
  Decision,
  LoopCheckpoint,
  Perception,
  Reasoner,
  ToolBox,
} from './agent-loop.types.js';
import { renderPerception } from './perception-prompt.js';

const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };

function scripted(decisions: Decision[]) {
  const perceptions: Perception[] = [];
  const reasoner: Reasoner = {
    reason: (perception) => {
      perceptions.push(structuredClone(perception));
      const decision = decisions.shift();
      if (!decision) throw new Error('sem decisão roteirizada');
      return Promise.resolve({ decision, usage, finishReason: 'stop' });
    },
  };
  return { reasoner, perceptions };
}

const tools: ToolBox = {
  specs: () => [{ id: 'sql', description: 'Roda SQL', inputSchema: {} }],
  execute: () => Promise.resolve({ ok: true, output: 'ok' }),
};

const goal = { status: 'in_progress' as const, progress: 'entendendo' };
const ask: Decision = {
  kind: 'ask_user',
  thought: 'Falta saber o banco',
  questions: [
    { question: 'Qual banco de dados?', options: ['PostgreSQL', 'MySQL'] },
    { question: 'Qual o nome da tabela?', options: [] },
  ],
  goal,
};
const useSql: Decision = {
  kind: 'use_tool',
  thought: 'consultar',
  tool: 'sql',
  input: { q: 'select 1' },
  goal,
};
const done: Decision = {
  kind: 'final_answer',
  thought: 'pronto',
  answer: 'select * from agentes',
  goal: { status: 'achieved', progress: 'script entregue' },
};

const signal = () => new AbortController().signal;
const loop = (maxIterations = 6, maxQuestionRounds = 2) =>
  new AgentLoop({ maxIterations, maxRepeatedActions: 3, maxQuestionRounds });

describe('AgentLoop: perguntar ao usuário', () => {
  it('pausa em waiting_user devolvendo as perguntas e o checkpoint', async () => {
    const { reasoner } = scripted([useSql, ask]);
    const result = await loop().run({
      task: 'gere o script',
      reasoner,
      tools,
      signal: signal(),
    });

    expect(result).toMatchObject({
      stopReason: 'needs_input',
      finalState: 'waiting_user',
      iterations: 2,
      answer: '',
    });
    expect(result.pause?.questions).toEqual(
      ask.kind === 'ask_user' ? ask.questions : [],
    );
    expect(result.transitions.at(-1)).toMatchObject({
      from: 'reasoning',
      to: 'waiting_user',
      event: 'asked',
      iteration: 2,
    });
    expect(result.pause?.checkpoint).toMatchObject({
      version: 1,
      iteration: 2,
      toolCalls: 1,
      questionRounds: 1,
      transitionCount: result.transitions.length,
      usage: { inputTokens: 20 },
    });
    expect(result.pause?.checkpoint.history.at(-1)?.questions).toEqual([
      { question: 'Qual banco de dados?', answer: null },
      { question: 'Qual o nome da tabela?', answer: null },
    ]);
  });

  it('retoma de onde parou com as respostas no histórico', async () => {
    const first = await loop().run({
      task: 'gere o script',
      reasoner: scripted([ask]).reasoner,
      tools,
      signal: signal(),
    });
    // O checkpoint passa pelo banco como JSON.
    const checkpoint = JSON.parse(
      JSON.stringify(first.pause?.checkpoint),
    ) as LoopCheckpoint;

    const { reasoner, perceptions } = scripted([done]);
    const resumed = await loop().run({
      task: 'gere o script',
      reasoner,
      tools,
      signal: signal(),
      resume: { checkpoint, answers: ['PostgreSQL', '  agentes  '] },
    });

    expect(resumed).toMatchObject({
      stopReason: 'goal_achieved',
      finalState: 'completed',
      answer: 'select * from agentes',
      iterations: 2,
      // Uso acumulado: a volta da pergunta e a da resposta.
      usage: { inputTokens: 20, outputTokens: 10, totalTokens: 30 },
    });
    expect(perceptions[0].iteration).toBe(2);
    expect(perceptions[0].history.at(-1)?.questions).toEqual([
      { question: 'Qual banco de dados?', answer: 'PostgreSQL' },
      { question: 'Qual o nome da tabela?', answer: 'agentes' },
    ]);
    expect(renderPerception(perceptions[0])).toContain(
      '- Qual banco de dados?\n  Resposta: PostgreSQL',
    );
    // Só os passos e transições novos, com a numeração continuada.
    expect(resumed.steps.every((step) => step.iteration === 2)).toBe(true);
    expect(resumed.transitions[0]).toMatchObject({
      index: checkpoint.transitionCount,
      from: 'waiting_user',
      to: 'perceiving',
      event: 'resumed',
    });
  });

  it('esgotadas as rodadas, não oferece perguntar e encerra se insistir', async () => {
    const { reasoner, perceptions } = scripted([ask]);
    const first = await loop(6, 1).run({
      task: 't',
      reasoner,
      tools,
      signal: signal(),
    });
    expect(perceptions[0].canAsk).toBe(true);

    const again = scripted([ask]);
    const result = await loop(6, 1).run({
      task: 't',
      reasoner: again.reasoner,
      tools,
      signal: signal(),
      resume: { checkpoint: first.pause!.checkpoint, answers: ['a', 'b'] },
    });
    expect(again.perceptions[0].canAsk).toBe(false);
    expect(renderPerception(again.perceptions[0])).toContain(
      '"ask_user" não é permitida agora',
    );
    expect(result).toMatchObject({
      stopReason: 'max_iterations',
      finalState: 'stopped',
      pause: null,
    });
    expect(result.answer).toContain('Qual banco de dados?');
  });

  it('na última volta não pode perguntar', async () => {
    const { reasoner, perceptions } = scripted([useSql, done]);
    await loop(2).run({ task: 't', reasoner, tools, signal: signal() });
    expect(perceptions.map((p) => p.canAsk)).toEqual([true, false]);
  });

  it('o prompt explica quando e como perguntar', () => {
    const text = renderPerception({
      task: 't',
      objective: 'o',
      current: {
        state: 'perceiving',
        goalStatus: 'pending',
        progress: '',
        toolCalls: 0,
        failedToolCalls: 0,
      },
      iteration: 1,
      maxIterations: 8,
      tools: [],
      history: [],
      mustAnswer: null,
      canAsk: true,
    });
    expect(text).toContain('# Quando perguntar ao usuário');
    expect(text).toContain('"ask_user" → Aguardando o usuário');
  });
});
