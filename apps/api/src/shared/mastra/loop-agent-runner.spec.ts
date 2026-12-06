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
        action: 'use_tool',
        tool: 'google_search',
        toolInput: '{"query":"nest"}',
        answer: null,
      }),
    ).toEqual({
      kind: 'use_tool',
      thought: 'buscar',
      tool: 'google_search',
      input: { query: 'nest' },
    });
  });

  it('JSON inválido segue como texto para a tool recusar', () => {
    const decision = toDecision({
      thought: '',
      action: 'use_tool',
      tool: 'shell',
      toolInput: 'ls -la',
      answer: null,
    });
    expect(decision).toMatchObject({ kind: 'use_tool', input: 'ls -la' });
  });

  it('use_tool sem tool vira resposta final', () => {
    expect(
      toDecision({
        thought: 'acho que é isso',
        action: 'use_tool',
        tool: null,
        toolInput: null,
        answer: null,
      }),
    ).toEqual({
      kind: 'final_answer',
      thought: 'acho que é isso',
      answer: 'acho que é isso',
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
      stopReason: 'final_answer',
      iterations: 1,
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
    expect(result.finishReason).toBe('final_answer');
    expect(result.steps.map((s) => [s.type, s.phase, s.iteration])).toEqual([
      ['perception', 'perceive', 1],
      ['model', 'reason', 1],
      ['tool_call', 'act', 1],
      ['error', 'observe', 1],
    ]);
  });
});
