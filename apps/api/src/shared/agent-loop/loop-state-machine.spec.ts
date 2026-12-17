import { AgentLoop } from './agent-loop.js';
import {
  AgentLoopError,
  type Decision,
  type LoopProgress,
  type Reasoner,
  type ToolBox,
} from './agent-loop.types.js';
import {
  allowedEvents,
  InvalidTransitionError,
  LoopStateMachine,
  nextState,
} from './loop-state-machine.js';

const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 };

function reasonerOf(...decisions: Decision[]): Reasoner {
  return {
    reason: () => {
      const decision = decisions.shift();
      if (!decision) throw new Error('sem decisão');
      return Promise.resolve({ decision, usage, finishReason: 'stop' });
    },
  };
}

const tools: ToolBox = {
  specs: () => [{ id: 'calc', description: 'c', inputSchema: {} }],
  execute: () => Promise.resolve({ ok: true, output: 1 }),
};

const useCalc: Decision = {
  kind: 'use_tool',
  thought: 'calcular',
  tool: 'calc',
  input: { x: 1 },
  goal: { status: 'in_progress', progress: 'falta calcular' },
};
const done: Decision = {
  kind: 'final_answer',
  thought: 'ok',
  answer: '1',
  goal: { status: 'achieved', progress: 'calculado' },
};

const signal = () => new AbortController().signal;
const loop = (maxIterations = 5) =>
  new AgentLoop({ maxIterations, maxRepeatedActions: 3, maxQuestionRounds: 2 });

describe('LoopStateMachine', () => {
  it('segue só as transições da tabela', () => {
    expect(nextState('idle', 'start')).toBe('perceiving');
    expect(nextState('reasoning', 'tool_chosen')).toBe('acting');
    expect(nextState('reasoning', 'answered')).toBe('completed');
    expect(nextState('observing', 'iterate')).toBe('perceiving');
    expect(nextState('acting', 'answered')).toBeNull();
    expect(allowedEvents('reasoning')).toEqual([
      'tool_chosen',
      'answered',
      'forced_stop',
      'asked',
      'error',
      'plan_proposed',
      'tool_refused',
    ]);
  });

  it('aprovação: o plano pausa e a decisão retoma ou encerra (spec 007)', () => {
    expect(nextState('reasoning', 'plan_proposed')).toBe('waiting_approval');
    expect(nextState('reasoning', 'tool_refused')).toBe('observing');
    expect(nextState('waiting_approval', 'approved')).toBe('perceiving');
    expect(nextState('waiting_approval', 'revision_requested')).toBe(
      'perceiving',
    );
    expect(nextState('waiting_approval', 'cancelled')).toBe('stopped');
    expect(nextState('waiting_user', 'approved')).toBeNull();
  });

  it('qualquer estado não final vai para failed; estados finais não saem', () => {
    expect(nextState('acting', 'error')).toBe('failed');
    expect(allowedEvents('completed')).toEqual([]);
    expect(nextState('failed', 'error')).toBeNull();
  });

  it('recusa transição inválida e registra as válidas em ordem', () => {
    const seen: string[] = [];
    const machine = new LoopStateMachine((t) => seen.push(`${t.from}>${t.to}`));
    expect(() => machine.transition('acted', 1, 'x')).toThrow(
      InvalidTransitionError,
    );
    machine.transition('start', 1, 'início');
    machine.transition('perceived', 1, 'pronto');
    expect(machine.state).toBe('reasoning');
    expect(seen).toEqual(['idle>perceiving', 'perceiving>reasoning']);
    expect(machine.transitions.map((t) => t.index)).toEqual([0, 1]);
  });
});

describe('AgentLoop com estado, objetivo e transições', () => {
  it('registra cada transição até completed', async () => {
    const result = await loop().run({
      task: 'calcule',
      reasoner: reasonerOf(useCalc, done),
      tools,
      signal: signal(),
    });
    expect(result.finalState).toBe('completed');
    expect(result.transitions.map((t) => [t.event, t.to, t.iteration])).toEqual(
      [
        ['start', 'perceiving', 1],
        ['perceived', 'reasoning', 1],
        ['tool_chosen', 'acting', 1],
        ['acted', 'observing', 1],
        ['iterate', 'perceiving', 2],
        ['perceived', 'reasoning', 2],
        ['answered', 'completed', 2],
      ],
    );
    expect(result.transitions.every((t) => t.reason.length > 0)).toBe(true);
  });

  it('sem objetivo na versão, a tarefa é o objetivo; o modelo atualiza o andamento', async () => {
    const result = await loop().run({
      task: 'calcule 1',
      reasoner: reasonerOf(useCalc, done),
      tools,
      signal: signal(),
    });
    expect(result.goal).toEqual({
      objective: 'calcule 1',
      status: 'achieved',
      progress: 'calculado',
    });
    expect(result.stopReason).toBe('goal_achieved');
  });

  it('objetivo da versão e estado atual chegam ao modelo a cada volta', async () => {
    const perceptions: Parameters<Reasoner['reason']>[0][] = [];
    const decisions = [useCalc, done];
    await loop().run({
      task: 'calcule',
      objective: '  Entregar o número  ',
      reasoner: {
        reason: (perception) => {
          perceptions.push(perception);
          return Promise.resolve({
            decision: decisions.shift()!,
            usage,
            finishReason: 'stop',
          });
        },
      },
      tools,
      signal: signal(),
    });
    expect(perceptions[0]).toMatchObject({
      objective: 'Entregar o número',
      current: {
        state: 'perceiving',
        goalStatus: 'pending',
        toolCalls: 0,
      },
    });
    expect(perceptions[1].current).toMatchObject({
      goalStatus: 'in_progress',
      progress: 'falta calcular',
      toolCalls: 1,
      failedToolCalls: 0,
    });
  });

  it('objetivo bloqueado encerra em completed com goal_blocked', async () => {
    const result = await loop().run({
      task: 't',
      reasoner: reasonerOf({
        kind: 'final_answer',
        thought: 'sem acesso',
        answer: 'Não consigo: falta a chave.',
        goal: { status: 'blocked', progress: 'falta credencial' },
      }),
      tools,
      signal: signal(),
    });
    expect(result).toMatchObject({
      stopReason: 'goal_blocked',
      finalState: 'completed',
      goal: { status: 'blocked' },
    });
  });

  it('insistir em agir quando precisa responder termina em stopped', async () => {
    const result = await loop(1).run({
      task: 't',
      reasoner: reasonerOf(useCalc),
      tools,
      signal: signal(),
    });
    expect(result.finalState).toBe('stopped');
    expect(result.transitions.at(-1)).toMatchObject({
      event: 'forced_stop',
      from: 'reasoning',
      to: 'stopped',
    });
  });

  it('falha no meio termina em failed, com as transições no parcial', async () => {
    const error = await loop()
      .run({
        task: 't',
        reasoner: { reason: () => Promise.reject(new Error('503')) },
        tools,
        signal: signal(),
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AgentLoopError);
    const { partial } = error as AgentLoopError;
    expect(partial.finalState).toBe('failed');
    expect(partial.transitions.at(-1)).toMatchObject({
      event: 'error',
      from: 'reasoning',
      to: 'failed',
    });
  });

  it('avisa cada transição ao vivo, com o objetivo atualizado', async () => {
    const updates: LoopProgress[] = [];
    await loop().run({
      task: 't',
      reasoner: reasonerOf(useCalc, done),
      tools,
      signal: signal(),
      onProgress: (progress) => updates.push(progress),
    });
    expect(updates.map((u) => u.state)).toEqual([
      'perceiving',
      'reasoning',
      'acting',
      'observing',
      'perceiving',
      'reasoning',
      'completed',
    ]);
    expect(updates.at(-1)?.goal.status).toBe('achieved');
  });

  it('erro em quem acompanha não derruba a execução', async () => {
    const result = await loop().run({
      task: 't',
      reasoner: reasonerOf(done),
      tools,
      signal: signal(),
      onProgress: () => {
        throw new Error('banco fora');
      },
    });
    expect(result.finalState).toBe('completed');
  });
});
