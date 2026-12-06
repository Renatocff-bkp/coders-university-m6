import type { AgentLoopConfig } from './agent-loop.types.js';

export const AGENT_LOOP_CONFIG = Symbol('AGENT_LOOP_CONFIG');

export const DEFAULT_MAX_ITERATIONS = 8;
export const DEFAULT_MAX_REPEATED_ACTIONS = 3;
export const DEFAULT_MAX_QUESTION_ROUNDS = 3;

/** Lido no boot: valor inválido derruba a API com mensagem clara. */
export function loadAgentLoopConfig(
  env: Record<string, string | undefined> = process.env,
): AgentLoopConfig {
  return {
    maxIterations: positiveInt(
      env,
      'AGENT_LOOP_MAX_ITERATIONS',
      DEFAULT_MAX_ITERATIONS,
    ),
    maxRepeatedActions: positiveInt(
      env,
      'AGENT_LOOP_MAX_REPEATED_ACTIONS',
      DEFAULT_MAX_REPEATED_ACTIONS,
    ),
    maxQuestionRounds: positiveInt(
      env,
      'AGENT_LOOP_MAX_QUESTION_ROUNDS',
      DEFAULT_MAX_QUESTION_ROUNDS,
    ),
  };
}

function positiveInt(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
): number {
  const raw = env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} deve ser um inteiro positivo (recebido: ${raw}).`);
  }
  return value;
}
