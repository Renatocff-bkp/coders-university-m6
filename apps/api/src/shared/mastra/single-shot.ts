import type { Agent } from '@mastra/core/agent';

import type { AgentRunRequest, AgentRunResult } from './agent-runner.js';
import { modelSettings, toUsage } from './mastra-reasoner.js';
import { toRunError } from './provider-errors.js';

/**
 * Modo single shot: uma chamada ao modelo com as instruções da versão (o
 * system do `Agent`) e a entrada da Run. Sem loop, sem tools e sem perguntas
 * ao usuário; o objetivo, se houver, vai junto como orientação.
 */
export async function runSingleShot(
  agent: Agent,
  request: AgentRunRequest,
): Promise<AgentRunResult> {
  try {
    const output = await agent.generate(singleShotPrompt(request), {
      abortSignal: request.signal,
      ...modelSettings(request.version.temperature),
    });
    if (output.error) {
      throw output.error;
    }
    const text = output.text ?? '';
    const usage = toUsage(output.totalUsage);
    const finishReason = output.finishReason ?? null;
    return {
      text,
      finishReason,
      usage,
      // Um passo só, fora do loop (sem volta nem fase).
      steps: [{ type: 'model', text, usage, finishReason }],
    };
  } catch (error) {
    throw toRunError(error, request.signal);
  }
}

export function singleShotPrompt(request: AgentRunRequest): string {
  const objective = request.version.objective?.trim();
  return objective
    ? `${request.input}\n\n# Objetivo\n${objective}`
    : request.input;
}
