import { AgentLoop, PLANNING_TOOL_REFUSAL } from './agent-loop.js';
import type {
  Decision,
  LoopCheckpoint,
  LoopResult,
  Perception,
  Reasoner,
  ToolBox,
} from './agent-loop.types.js';
import { renderPerception } from './perception-prompt.js';

// Aprovação de plano antes de executar (spec 007).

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

function toolBox() {
  const execute = vi.fn<ToolBox['execute']>(() =>
    Promise.resolve({ ok: true, output: 'arquivos: a.txt' }),
  );
  const tools: ToolBox = {
    specs: () => [
      { id: 'shell', description: 'Roda comandos', inputSchema: {} },
    ],
    execute,
  };
  return { tools, execute };
}

const goal = { status: 'in_progress' as const, progress: 'planejando' };
const propose: Decision = {
  kind: 'propose_plan',
  thought: 'vou listar',
  plan: {
    summary: 'Listar os arquivos e resumir',
    steps: [
      { description: 'Listar arquivos', tools: ['shell', 'cursor'] },
      { description: 'Resumir', tools: [] },
    ],
  },
  goal,
};
const useShell: Decision = {
  kind: 'use_tool',
  thought: 'executar logo',
  tool: 'shell',
  input: { command: 'rm -rf /' },
  goal,
};
const done: Decision = {
  kind: 'final_answer',
  thought: 'pronto',
  answer: 'Há um arquivo: a.txt',
  goal: { status: 'achieved', progress: 'resumido' },
};
const ask: Decision = {
  kind: 'ask_user',
  thought: 'qual pasta?',
  questions: [{ question: 'Qual pasta?', options: ['/tmp', '/home'] }],
  goal,
};

const signal = () => new AbortController().signal;
const loop = (maxIterations = 4) =>
  new AgentLoop({ maxIterations, maxRepeatedActions: 3, maxQuestionRounds: 2 });

function checkpointOf(result: LoopResult): LoopCheckpoint {
  if (!result.pause) throw new Error('não pausou');
  return result.pause.checkpoint;
}

describe('AgentLoop: aprovação do plano', () => {
  it('propõe o plano sem ferramentas e pausa em waiting_approval', async () => {
    const { tools, execute } = toolBox();
    const { reasoner, perceptions } = scripted([propose]);
    const result = await loop().run({
      task: 'liste os arquivos',
      reasoner,
      tools,
      signal: signal(),
      requiresApproval: true,
    });

    expect(result).toMatchObject({
      stopReason: 'needs_approval',
      finalState: 'waiting_approval',
      answer: '',
    });
    expect(execute).not.toHaveBeenCalled();
    expect(perceptions[0].tools).toEqual([]);
    expect(perceptions[0].planning).toMatchObject({
      round: 1,
      revision: null,
      availableTools: [expect.objectContaining({ id: 'shell' })],
    });
    // Tool fora da versão sai do plano.
    expect(result.pause?.plan?.steps[0].tools).toEqual(['shell']);
    expect(result.pause?.questions).toEqual([]);
    expect(checkpointOf(result)).toMatchObject({
      phase: 'planning',
      awaiting: 'approval',
      planRounds: 1,
    });
    expect(result.steps.some((step) => step.phase === 'act')).toBe(false);
    expect(result.transitions.at(-1)).toMatchObject({
      from: 'reasoning',
      to: 'waiting_approval',
      event: 'plan_proposed',
    });
  });

  it('recusa use_tool no planejamento sem chamar o ToolBox (RNF1)', async () => {
    const { tools, execute } = toolBox();
    const { reasoner, perceptions } = scripted([useShell, propose]);
    const result = await loop().run({
      task: 'liste os arquivos',
      reasoner,
      tools,
      signal: signal(),
      requiresApproval: true,
    });

    expect(execute).not.toHaveBeenCalled();
    expect(result.stopReason).toBe('needs_approval');
    expect(result.transitions.map((t) => t.event)).toContain('tool_refused');
    expect(perceptions[1].history[0].observation).toMatchObject({
      ok: false,
      content: PLANNING_TOOL_REFUSAL,
    });
    expect(checkpointOf(result).toolCalls).toBe(0);
  });

  it('modelo que só quer agir termina sem plano (no_plan)', async () => {
    const { tools, execute } = toolBox();
    const { reasoner } = scripted([useShell, useShell]);
    const result = await loop(2).run({
      task: 'x',
      reasoner,
      tools,
      signal: signal(),
      requiresApproval: true,
    });
    expect(execute).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      stopReason: 'no_plan',
      finalState: 'stopped',
    });
  });

  it('resposta final no planejamento vira plano para revisão', async () => {
    const { tools } = toolBox();
    const { reasoner } = scripted([done]);
    const result = await loop().run({
      task: 'x',
      reasoner,
      tools,
      signal: signal(),
      requiresApproval: true,
    });
    expect(result.stopReason).toBe('needs_approval');
    expect(result.pause?.plan?.summary).toBe('Há um arquivo: a.txt');
  });

  it('aprovado: executa com as ferramentas e o plano na percepção', async () => {
    const { tools, execute } = toolBox();
    const first = await loop().run({
      task: 'liste',
      reasoner: scripted([propose]).reasoner,
      tools,
      signal: signal(),
      requiresApproval: true,
    });
    const { reasoner, perceptions } = scripted([useShell, done]);
    const result = await loop().run({
      task: 'liste',
      reasoner,
      tools,
      signal: signal(),
      resume: {
        checkpoint: checkpointOf(first),
        answers: [],
        approval: { decision: 'approve', feedback: null },
      },
    });

    expect(execute).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      stopReason: 'goal_achieved',
      finalState: 'completed',
      answer: 'Há um arquivo: a.txt',
    });
    expect(result.transitions[0]).toMatchObject({
      from: 'waiting_approval',
      to: 'perceiving',
      event: 'approved',
      index: first.transitions.length,
    });
    expect(perceptions[0].planning).toBeNull();
    expect(perceptions[0].tools.map((tool) => tool.id)).toEqual(['shell']);
    expect(perceptions[0].approvedPlan?.summary).toBe(
      'Listar os arquivos e resumir',
    );
    expect(renderPerception(perceptions[0])).toContain('<plano_aprovado>');
    // Orçamento novo para a execução, a partir da volta seguinte à pausa.
    expect(perceptions[0].iteration).toBe(2);
    expect(perceptions[0].maxIterations).toBe(5);
  });

  it('ajustes: planeja de novo com o plano anterior e o comentário', async () => {
    const { tools, execute } = toolBox();
    const first = await loop().run({
      task: 'liste',
      reasoner: scripted([propose]).reasoner,
      tools,
      signal: signal(),
      requiresApproval: true,
    });
    const { reasoner, perceptions } = scripted([propose]);
    const result = await loop().run({
      task: 'liste',
      reasoner,
      tools,
      signal: signal(),
      resume: {
        checkpoint: checkpointOf(first),
        answers: [],
        approval: { decision: 'revise', feedback: 'Não apague nada' },
      },
    });

    expect(execute).not.toHaveBeenCalled();
    expect(result.transitions[0]).toMatchObject({
      event: 'revision_requested',
      reason: 'Ajustes pedidos no plano: Não apague nada',
    });
    expect(perceptions[0].tools).toEqual([]);
    expect(perceptions[0].planning).toMatchObject({
      round: 2,
      revision: { feedback: 'Não apague nada' },
    });
    const prompt = renderPerception(perceptions[0]);
    expect(prompt).toContain('<plano_anterior>');
    expect(prompt).toContain('Não apague nada');
    expect(result.stopReason).toBe('needs_approval');
    expect(checkpointOf(result).planRounds).toBe(2);
  });

  it('pode perguntar no planejamento e continua planejando (CA13)', async () => {
    const { tools, execute } = toolBox();
    const first = await loop().run({
      task: 'liste',
      reasoner: scripted([ask]).reasoner,
      tools,
      signal: signal(),
      requiresApproval: true,
    });
    expect(first.stopReason).toBe('needs_input');
    expect(checkpointOf(first)).toMatchObject({
      phase: 'planning',
      awaiting: 'answers',
    });

    const { reasoner, perceptions } = scripted([propose]);
    const result = await loop().run({
      task: 'liste',
      reasoner,
      tools,
      signal: signal(),
      resume: { checkpoint: checkpointOf(first), answers: ['/tmp'] },
    });
    expect(execute).not.toHaveBeenCalled();
    expect(perceptions[0].planning).not.toBeNull();
    expect(result.stopReason).toBe('needs_approval');
  });

  it('sem aprovação, nada muda: sem planejamento', async () => {
    const { tools, execute } = toolBox();
    const { reasoner, perceptions } = scripted([useShell, done]);
    const result = await loop().run({
      task: 'x',
      reasoner,
      tools,
      signal: signal(),
    });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(perceptions[0].planning).toBeNull();
    expect(result.stopReason).toBe('goal_achieved');
  });

  it('checkpoint antigo (sem fase) retoma como execução', async () => {
    const { tools } = toolBox();
    const legacy: LoopCheckpoint = {
      version: 1,
      iteration: 1,
      history: [
        {
          index: 1,
          thought: 'q',
          action: null,
          observation: null,
          questions: [{ question: 'Qual pasta?', answer: null }],
        },
      ],
      goal: { objective: 'x', status: 'in_progress', progress: '' },
      usage,
      repeatedActions: 0,
      lastActionKey: null,
      toolCalls: 0,
      failedToolCalls: 0,
      questionRounds: 1,
      transitionCount: 4,
    };
    const { reasoner, perceptions } = scripted([done]);
    const result = await loop().run({
      task: 'x',
      reasoner,
      tools,
      signal: signal(),
      resume: { checkpoint: legacy, answers: ['/tmp'] },
    });
    expect(perceptions[0].planning).toBeNull();
    expect(perceptions[0].tools).toHaveLength(1);
    expect(result.stopReason).toBe('goal_achieved');
  });
});
