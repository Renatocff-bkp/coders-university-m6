import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { AgentLoop } from './agent-loop.js';
import { loadAgentLoopConfig } from './agent-loop.config.js';
import {
  AgentLoopError,
  type Decision,
  type Perception,
  type Reasoner,
  type ToolBox,
  type ToolOutcome,
} from './agent-loop.types.js';
import { renderPerception } from './perception-prompt.js';

const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };

/** Reasoner que devolve as decisões em ordem e guarda as percepções. */
function scriptedReasoner(decisions: Decision[]) {
  const perceptions: Perception[] = [];
  const reasoner: Reasoner = {
    reason: (perception) => {
      perceptions.push(perception);
      const decision = decisions.shift();
      if (!decision) throw new Error('sem decisão roteirizada');
      return Promise.resolve({ decision, usage, finishReason: 'stop' });
    },
  };
  return { reasoner, perceptions };
}

function fakeTools(
  run: (id: string, input: unknown) => ToolOutcome = () => ({
    ok: true,
    output: { result: 42 },
  }),
): ToolBox & { calls: [string, unknown][] } {
  const calls: [string, unknown][] = [];
  return {
    calls,
    specs: () => [
      { id: 'calc', description: 'Calcula', inputSchema: { type: 'object' } },
    ],
    execute: (id, input) => {
      calls.push([id, input]);
      return Promise.resolve(run(id, input));
    },
  };
}

const useCalc = (thought: string, input: unknown = { x: 1 }): Decision => ({
  kind: 'use_tool',
  thought,
  tool: 'calc',
  input,
  goal: { status: 'in_progress', progress: `passo ${thought}` },
});
const answer = (text: string): Decision => ({
  kind: 'final_answer',
  thought: 'pronto',
  answer: text,
  goal: { status: 'achieved', progress: 'feito' },
});

const signal = () => new AbortController().signal;
const loop = (maxIterations = 5, maxRepeatedActions = 3) =>
  new AgentLoop({ maxIterations, maxRepeatedActions, maxQuestionRounds: 2 });

describe('AgentLoop', () => {
  it('sem precisar de tools, responde na primeira volta', async () => {
    const { reasoner } = scriptedReasoner([answer('oi')]);
    const result = await loop().run({
      task: 'diga oi',
      reasoner,
      tools: fakeTools(),
      signal: signal(),
    });
    expect(result).toMatchObject({
      answer: 'oi',
      stopReason: 'goal_achieved',
      iterations: 1,
      usage,
    });
    expect(result.steps.map((s) => s.phase)).toEqual(['perceive', 'reason']);
  });

  it('percebe → raciocina → age → observa → itera até a resposta', async () => {
    const { reasoner, perceptions } = scriptedReasoner([
      useCalc('preciso calcular'),
      answer('42'),
    ]);
    const tools = fakeTools();
    const result = await loop().run({
      task: 'quanto é?',
      reasoner,
      tools,
      signal: signal(),
    });

    expect(tools.calls).toEqual([['calc', { x: 1 }]]);
    expect(result.answer).toBe('42');
    expect(result.iterations).toBe(2);
    expect(result.usage).toEqual({
      inputTokens: 20,
      outputTokens: 10,
      totalTokens: 30,
    });
    expect(result.steps.map((s) => [s.iteration, s.phase])).toEqual([
      [1, 'perceive'],
      [1, 'reason'],
      [1, 'act'],
      [1, 'observe'],
      [2, 'perceive'],
      [2, 'reason'],
    ]);
    // A segunda percepção já carrega a ação e a observação da primeira.
    expect(perceptions[1].history).toEqual([
      {
        index: 1,
        thought: 'preciso calcular',
        action: { tool: 'calc', input: { x: 1 } },
        observation: expect.objectContaining({
          tool: 'calc',
          ok: true,
          content: '{"result":42}',
          repeated: false,
        }),
      },
    ]);
  });

  it('erro da tool vira observação e o loop continua', async () => {
    const { reasoner, perceptions } = scriptedReasoner([
      useCalc('tenta'),
      answer('desisti'),
    ]);
    const result = await loop().run({
      task: 't',
      reasoner,
      tools: fakeTools(() => ({ ok: false, error: 'entrada inválida' })),
      signal: signal(),
    });
    expect(result.answer).toBe('desisti');
    expect(result.steps.find((s) => s.phase === 'observe')?.ok).toBe(false);
    expect(perceptions[1].history[0].observation).toMatchObject({
      ok: false,
      content: 'entrada inválida',
    });
  });

  it('exceção da tool também vira observação', async () => {
    const { reasoner } = scriptedReasoner([useCalc('tenta'), answer('ok')]);
    const tools = fakeTools(() => {
      throw new Error('explodiu');
    });
    const result = await loop().run({
      task: 't',
      reasoner,
      tools,
      signal: signal(),
    });
    expect(result.steps[3].text).toContain('A ferramenta falhou: explodiu');
  });

  it('na última volta tira as tools e pede a resposta', async () => {
    const { reasoner, perceptions } = scriptedReasoner([
      useCalc('a', { x: 1 }),
      useCalc('b', { x: 2 }),
      answer('final'),
    ]);
    const result = await loop(3).run({
      task: 't',
      reasoner,
      tools: fakeTools(),
      signal: signal(),
    });
    expect(result.answer).toBe('final');
    expect(perceptions[2]).toMatchObject({
      tools: [],
      mustAnswer: 'iteration_limit',
    });
    expect(renderPerception(perceptions[2])).toContain('Esta é a última volta');
  });

  it('se insistir em agir na última volta, encerra sem executar', async () => {
    const { reasoner } = scriptedReasoner([
      useCalc('a', { x: 1 }),
      useCalc('ainda quero calcular', { x: 2 }),
    ]);
    const tools = fakeTools();
    const result = await loop(2).run({
      task: 't',
      reasoner,
      tools,
      signal: signal(),
    });
    expect(tools.calls).toHaveLength(1);
    expect(result.stopReason).toBe('max_iterations');
    expect(result.answer).toContain('Não cheguei a uma resposta final em 2');
  });

  it('ação repetida força a resposta antes do limite', async () => {
    const { reasoner, perceptions } = scriptedReasoner([
      useCalc('1'),
      useCalc('2'),
      answer('parei'),
    ]);
    const result = await loop(8, 2).run({
      task: 't',
      reasoner,
      tools: fakeTools(),
      signal: signal(),
    });
    expect(result.iterations).toBe(3);
    expect(perceptions[1].history[0].observation?.repeated).toBe(false);
    expect(perceptions[2].history[1].observation?.repeated).toBe(true);
    expect(perceptions[2].mustAnswer).toBe('repeated_action');
  });

  it('falha do modelo vira AgentLoopError com o parcial', async () => {
    const reasoner: Reasoner = {
      reason: vi
        .fn()
        .mockResolvedValueOnce({
          decision: useCalc('a'),
          usage,
          finishReason: 'stop',
        })
        .mockRejectedValueOnce(new Error('429')),
    };
    const error = await loop()
      .run({ task: 't', reasoner, tools: fakeTools(), signal: signal() })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AgentLoopError);
    const failure = error as AgentLoopError;
    expect((failure.cause as Error).message).toBe('429');
    expect(failure.partial.steps.map((s) => s.phase)).toEqual([
      'perceive',
      'reason',
      'act',
      'observe',
      'perceive',
    ]);
    expect(failure.partial.usage.inputTokens).toBe(10);
  });

  it('para quando o sinal aborta', async () => {
    const controller = new AbortController();
    const { reasoner } = scriptedReasoner([useCalc('a'), answer('x')]);
    const tools = fakeTools(() => {
      controller.abort(new Error('timeout'));
      return { ok: true, output: 1 };
    });
    await expect(
      loop().run({ task: 't', reasoner, tools, signal: controller.signal }),
    ).rejects.toBeInstanceOf(AgentLoopError);
  });
});

describe('renderPerception', () => {
  it('inclui tarefa, ferramentas, histórico e a volta atual', () => {
    const text = renderPerception({
      task: 'Pesquise X',
      objective: 'Listar 3 fontes sobre X',
      current: {
        state: 'perceiving',
        goalStatus: 'in_progress',
        progress: 'achei 1 fonte',
        toolCalls: 1,
        failedToolCalls: 0,
      },
      iteration: 2,
      maxIterations: 8,
      tools: [
        {
          id: 'google_search',
          description: 'Busca',
          inputSchema: { type: 'object' },
        },
      ],
      history: [
        {
          index: 1,
          thought: 'vou buscar',
          action: { tool: 'google_search', input: { query: 'X' } },
          observation: {
            tool: 'google_search',
            ok: true,
            content: 'resultados',
            durationMs: 3,
            repeated: false,
          },
        },
      ],
      mustAnswer: null,
      canAsk: true,
    });
    expect(text).toContain('# Tarefa\nPesquise X');
    expect(text).toContain('# Objetivo\nListar 3 fontes sobre X');
    expect(text).toContain('- Objetivo: em andamento');
    expect(text).toContain('- Progresso: achei 1 fonte');
    expect(text).toContain('# Transições possíveis a partir daqui');
    expect(text).toContain('`goalStatus`');
    expect(text).toContain('## google_search\nBusca');
    expect(text).toContain('Ação: google_search com {"query":"X"}');
    expect(text).toContain('Observação (sucesso):\nresultados');
    expect(text).toContain('Volta 2 de 8.');
  });
});

describe('loadAgentLoopConfig', () => {
  it('usa padrões e valida no boot', () => {
    expect(loadAgentLoopConfig({})).toEqual({
      maxIterations: 8,
      maxRepeatedActions: 3,
      maxQuestionRounds: 3,
    });
    expect(loadAgentLoopConfig({ AGENT_LOOP_MAX_ITERATIONS: '3' })).toEqual({
      maxIterations: 3,
      maxRepeatedActions: 3,
      maxQuestionRounds: 3,
    });
    expect(() =>
      loadAgentLoopConfig({ AGENT_LOOP_MAX_ITERATIONS: '0' }),
    ).toThrow('AGENT_LOOP_MAX_ITERATIONS deve ser um inteiro positivo');
  });
});

describe('arquitetura do loop', () => {
  it('não depende da Mastra, do Nest, do Zod nem dos módulos', () => {
    const dir = import.meta.dirname;
    const files = readdirSync(dir).filter(
      (name) => name.endsWith('.ts') && !name.endsWith('.spec.ts'),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const source = readFileSync(join(dir, name), 'utf8');
      expect(source, name).not.toMatch(
        /from ['"](@mastra\/|@nestjs\/|zod['"]|[^'"]*modules\/|[^'"]*\/mastra\/)/,
      );
    }
  });
});
