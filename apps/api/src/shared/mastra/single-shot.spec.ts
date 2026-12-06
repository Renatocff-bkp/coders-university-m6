import type { Agent } from '@mastra/core/agent';

import type { AgentRunRequest } from './agent-runner.js';
import { AgentRunError } from './agent-runner.js';
import { MastraReasoner } from './mastra-reasoner.js';
import { runSingleShot, singleShotPrompt } from './single-shot.js';

const totalUsage = { inputTokens: 10, outputTokens: 4, totalTokens: 14 };

function fakeAgent(output: object) {
  const generate = vi.fn().mockResolvedValue(output);
  return { agent: { generate } as unknown as Agent, generate };
}

const request = (version: Partial<AgentRunRequest['version']> = {}) =>
  ({
    agentId: 'a',
    agentName: 'Agente',
    input: 'Resuma o texto',
    signal: new AbortController().signal,
    version: {
      id: 'v',
      number: 1,
      instructions: 'Seja breve.',
      model: 'anthropic/claude-haiku-5-5',
      ...version,
    },
  }) satisfies AgentRunRequest;

describe('single shot', () => {
  it('uma chamada ao modelo, com a temperatura, e um passo só', async () => {
    const { agent, generate } = fakeAgent({
      text: 'Resumo.',
      finishReason: 'stop',
      totalUsage,
    });
    const result = await runSingleShot(agent, request({ temperature: 0.4 }));

    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith('Resuma o texto', {
      abortSignal: expect.any(AbortSignal),
      modelSettings: { temperature: 0.4 },
    });
    expect(result).toEqual({
      text: 'Resumo.',
      finishReason: 'stop',
      usage: totalUsage,
      steps: [
        {
          type: 'model',
          text: 'Resumo.',
          usage: totalUsage,
          finishReason: 'stop',
        },
      ],
    });
    expect(result.loop).toBeUndefined();
  });

  it('sem temperatura não manda modelSettings; objetivo vai no prompt', async () => {
    const { agent, generate } = fakeAgent({ text: 'ok', totalUsage });
    await runSingleShot(agent, request({ objective: 'Até 3 linhas' }));
    expect(generate).toHaveBeenCalledWith(
      'Resuma o texto\n\n# Objetivo\nAté 3 linhas',
      { abortSignal: expect.any(AbortSignal) },
    );
    expect(singleShotPrompt(request({ objective: '  ' }))).toBe(
      'Resuma o texto',
    );
  });

  it('erro do provedor vira AgentRunError', async () => {
    const { agent } = fakeAgent({ error: new Error('boom'), totalUsage });
    await expect(runSingleShot(agent, request())).rejects.toBeInstanceOf(
      AgentRunError,
    );
  });

  it('o Raciocinar do loop também usa a temperatura', async () => {
    const { agent, generate } = fakeAgent({
      object: null,
      text: 'fim',
      totalUsage,
    });
    await new MastraReasoner(agent, 1.2).reason(
      {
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
        maxIterations: 2,
        tools: [],
        history: [],
        mustAnswer: null,
        canAsk: false,
      },
      new AbortController().signal,
    );
    expect(generate.mock.calls[0][1]).toMatchObject({
      modelSettings: { temperature: 1.2 },
    });
  });
});
