import { Inject, Injectable } from '@nestjs/common';

import {
  AGENT_LOOP_CONFIG,
  AgentLoop,
  AgentLoopError,
  type AgentLoopConfig,
  type LoopCheckpoint,
  type LoopResult,
  type LoopStep,
} from '../agent-loop/index.js';
import type {
  AgentRunRequest,
  AgentRunResult,
  AgentRunStep,
  AgentRunner,
} from './agent-runner.js';
import { AgentRegistry } from './agent.registry.js';
import { toRunError } from './provider-errors.js';
import { MastraReasoner } from './mastra-reasoner.js';
import { runSingleShot } from './single-shot.js';
import { AgentToolBox } from './tools/agent-toolbox.js';

/**
 * Executa a versão gravada na Run pelo nosso loop (Perceber → Raciocinar →
 * Agir → Observar → Iterar). A Mastra entra só no Raciocinar, como cliente
 * do modelo; as tools rodam pelo `AgentToolBox`.
 */
@Injectable()
export class LoopAgentRunner implements AgentRunner {
  private readonly loop: AgentLoop;

  constructor(
    private readonly registry: AgentRegistry,
    @Inject(AGENT_LOOP_CONFIG) config: AgentLoopConfig,
  ) {
    this.loop = new AgentLoop(config);
  }

  async run(request: AgentRunRequest): Promise<AgentRunResult> {
    const agent = this.registry.resolve({
      agentId: request.agentId,
      versionId: request.version.id,
      name: request.agentName,
      instructions: request.version.instructions,
      model: request.version.model,
    });

    if (request.version.executionMode === 'single_shot') {
      return runSingleShot(agent, request);
    }

    try {
      const result = await this.loop.run({
        task: request.input,
        objective: request.version.objective,
        reasoner: new MastraReasoner(
          agent,
          request.version.temperature ?? null,
        ),
        tools: AgentToolBox.fromIds(request.version.tools ?? [], undefined, {
          knowledge: request.knowledge,
        }),
        signal: request.signal,
        memory: request.memory,
        requiresApproval: request.version.requiresApproval ?? false,
        resume: request.resume
          ? {
              checkpoint: toCheckpoint(request.resume.checkpoint),
              answers: request.resume.answers,
              approval: request.resume.approval ?? null,
            }
          : undefined,
        onProgress: request.onProgress
          ? (progress) =>
              request.onProgress?.({
                notes: progress.notes,
                state: progress.state,
                iteration: progress.iteration,
                objective: progress.goal.objective,
                goalStatus: progress.goal.status,
                progress: progress.goal.progress,
              })
          : undefined,
      });
      return toRunResult(result);
    } catch (error) {
      if (error instanceof AgentLoopError) {
        throw toRunError(
          error.cause,
          request.signal,
          toRunResult(error.partial),
        );
      }
      throw toRunError(error, request.signal);
    }
  }
}

export function toRunResult(result: LoopResult): AgentRunResult {
  return {
    text: result.answer,
    finishReason: result.stopReason,
    usage: result.usage,
    steps: result.steps.map(toRunStep),
    loop: {
      state: result.finalState,
      objective: result.goal.objective,
      goalStatus: result.goal.status,
      progress: result.goal.progress,
      notes: result.notes,
      transitions: result.transitions,
    },
    pause: result.pause ?? undefined,
  };
}

const STEP_TYPES = {
  perceive: 'perception',
  reason: 'model',
  act: 'tool_call',
  observe: 'tool_result',
} as const satisfies Record<LoopStep['phase'], AgentRunStep['type']>;

function toRunStep(step: LoopStep): AgentRunStep {
  return {
    type:
      step.phase === 'observe' && !step.ok ? 'error' : STEP_TYPES[step.phase],
    phase: step.phase,
    iteration: step.iteration,
    text: step.text,
    usage: step.usage ?? {
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
    },
    finishReason: step.finishReason,
  };
}

/** O checkpoint vem do banco: confere o formato antes de retomar. */
function toCheckpoint(value: unknown): LoopCheckpoint {
  const checkpoint = value as Partial<LoopCheckpoint> | null;
  if (
    !checkpoint ||
    checkpoint.version !== 1 ||
    !Array.isArray(checkpoint.history) ||
    typeof checkpoint.iteration !== 'number'
  ) {
    throw new Error('Checkpoint do loop inválido: não dá para retomar.');
  }
  return checkpoint as LoopCheckpoint;
}
