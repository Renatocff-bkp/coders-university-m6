import { AgentToolBox } from './tools/agent-toolbox.js';
import { toRunResult } from './loop-agent-runner.js';
import { toDecision } from './mastra-reasoner.js';
import { createShellTool } from './tools/shell.tool.js';

const signal = () => new AbortController().signal;

describe('toDecision', () => {
  it('use_tool com JSON vira ação com a entrada já interpretada', () => {
    expect(
      toDecision({
        thought: 'buscar',
        goalStatus: 'in_progress',
        progress: 'andamento',
        action: 'use_tool',
        tool: 'google_search',
        toolInput: '{"query":"nest"}',
        questions: null,
        answer: null,
      }),
    ).toEqual({
      kind: 'use_tool',
      thought: 'buscar',
      tool: 'google_search',
      input: { query: 'nest' },
      goal: { status: 'in_progress', progress: 'andamento' },
    });
  });

  it('JSON inválido segue como texto para a tool recusar', () => {
    const decision = toDecision({
      thought: '',
      goalStatus: 'in_progress',
      progress: 'andamento',
      action: 'use_tool',
      tool: 'shell',
      toolInput: 'ls -la',
      questions: null,
      answer: null,
    });
    expect(decision).toMatchObject({ kind: 'use_tool', input: 'ls -la' });
  });

  it('use_tool sem tool vira resposta final', () => {
    expect(
      toDecision({
        thought: 'acho que é isso',
        goalStatus: 'in_progress',
        progress: 'andamento',
        action: 'use_tool',
        tool: null,
        toolInput: null,
        questions: null,
        answer: null,
      }),
    ).toEqual({
      kind: 'final_answer',
      thought: 'acho que é isso',
      answer: 'acho que é isso',
      goal: { status: 'in_progress', progress: 'andamento' },
    });
  });
});

describe('AgentToolBox', () => {
  const runner = vi.fn().mockResolvedValue({
    exitCode: 0,
    stdout: 'ok',
    stderr: '',
    timedOut: false,
  });
  const box = new AgentToolBox({
    shell: createShellTool(
      {
        enabled: true,
        timeoutMs: 1000,
        allowedCommands: [],
      },
      runner,
    ),
  });

  it('descreve a tool com o JSON Schema da entrada', () => {
    const [spec] = box.specs();
    expect(spec.id).toBe('shell');
    expect(spec.inputSchema).toMatchObject({
      type: 'object',
      properties: { command: { type: 'string' } },
      required: ['command'],
    });
  });

  it('valida a entrada antes de executar', async () => {
    const outcome = await box.execute('shell', 'ls', signal());
    expect(outcome.ok).toBe(false);
    expect(runner).not.toHaveBeenCalled();
    if (!outcome.ok) expect(outcome.error).toMatch(/Entrada inválida/);
  });

  it('executa a tool e devolve a saída', async () => {
    const outcome = await box.execute('shell', { command: 'echo' }, signal());
    expect(outcome).toMatchObject({ ok: true, output: { stdout: 'ok' } });
  });

  it('tool desconhecida não lança', async () => {
    await expect(box.execute('ftp', {}, signal())).resolves.toEqual({
      ok: false,
      error: 'Ferramenta "ftp" não está disponível. Disponíveis: shell.',
    });
  });

  it('tool que responde ok: false vira falha', async () => {
    const off = new AgentToolBox({
      shell: createShellTool({
        enabled: false,
        timeoutMs: 1000,
        allowedCommands: [],
      }),
    });
    const outcome = await off.execute('shell', { command: 'ls' }, signal());
    expect(outcome.ok).toBe(false);
  });
});

describe('toRunResult', () => {
  it('mapeia fases do loop para os passos da Run', () => {
    const result = toRunResult({
      answer: 'fim',
      stopReason: 'goal_achieved',
      iterations: 1,
      finalState: 'completed',
      goal: { objective: 'o', status: 'achieved', progress: 'p' },
      notes: {},
      pause: null,
      transitions: [
        {
          index: 0,
          from: 'reasoning',
          to: 'completed',
          event: 'answered',
          iteration: 1,
          reason: 'Objetivo alcançado',
        },
      ],
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      steps: [
        {
          iteration: 1,
          phase: 'perceive',
          ok: true,
          text: 'p',
          usage: null,
          finishReason: null,
        },
        {
          iteration: 1,
          phase: 'reason',
          ok: true,
          text: 'r',
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
          finishReason: 'stop',
        },
        {
          iteration: 1,
          phase: 'act',
          ok: true,
          text: 'a',
          usage: null,
          finishReason: null,
        },
        {
          iteration: 1,
          phase: 'observe',
          ok: false,
          text: 'o',
          usage: null,
          finishReason: null,
        },
      ],
    });
    expect(result.text).toBe('fim');
    expect(result.finishReason).toBe('goal_achieved');
    expect(result.loop).toMatchObject({
      state: 'completed',
      objective: 'o',
      goalStatus: 'achieved',
      progress: 'p',
      transitions: [{ event: 'answered', to: 'completed' }],
    });
    expect(result.steps.map((s) => [s.type, s.phase, s.iteration])).toEqual([
      ['perception', 'perceive', 1],
      ['model', 'reason', 1],
      ['tool_call', 'act', 1],
      ['error', 'observe', 1],
    ]);
  });
});

describe('perguntas do modelo', () => {
  const raw = {
    thought: 'faltam dados',
    goalStatus: 'in_progress' as const,
    progress: '',
    action: 'ask_user' as const,
    tool: null,
    toolInput: null,
    answer: null,
  };

  it('ask_user vira pausa com as perguntas limpas e nos limites', () => {
    const decision = toDecision({
      ...raw,
      questions: [
        {
          question: '  Qual banco?  ',
          options: ['Postgres', ' Postgres ', ''],
        },
        { question: '   ', options: ['x'] },
        { question: 'Q2', options: ['a', 'b', 'c', 'd', 'e'] },
        { question: 'Q3', options: [] },
        { question: 'Q4', options: [] },
        { question: 'Q5', options: [] },
      ],
    });
    expect(decision).toMatchObject({ kind: 'ask_user' });
    if (decision.kind !== 'ask_user') return;
    expect(decision.questions).toEqual([
      { question: 'Qual banco?', options: ['Postgres'] },
      { question: 'Q2', options: ['a', 'b', 'c', 'd'] },
      { question: 'Q3', options: [] },
      { question: 'Q4', options: [] },
    ]);
  });

  it('ask_user sem perguntas vira resposta final', () => {
    expect(toDecision({ ...raw, questions: [] }).kind).toBe('final_answer');
  });
});
