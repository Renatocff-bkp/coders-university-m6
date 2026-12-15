// Memórias de longo prazo (spec 004), no contrato da API interna.
import type { AgentMemory } from '../../features/memory/types';
import { BASE_DATE, fixtureId, scheduledAgent } from './agents';
import { scheduledAgentRuns } from './runs';

export function makeMemory(
  n: number,
  overrides: Partial<AgentMemory> = {},
): AgentMemory {
  const createdAt = new Date(
    new Date(BASE_DATE).getTime() + n * 60_000,
  ).toISOString();
  return {
    id: fixtureId(50_000 + n),
    content: `Memória ${n}`,
    createdAt,
    updatedAt: createdAt,
    sourceRun: null,
    sourceVersionNumber: null,
    ...overrides,
  };
}

/** Memórias iniciais por agente: só o agendado tem algumas. */
export function defaultMemories(): Map<string, AgentMemory[]> {
  const run = scheduledAgentRuns[0];
  return new Map([
    [
      scheduledAgent.id,
      [
        makeMemory(2, {
          content: 'O time prefere o resumo em tópicos curtos, sem emojis.',
          sourceRun: run ? { id: run.id } : null,
          sourceVersionNumber: 1,
        }),
        makeMemory(1, {
          content:
            'Os PRs com o rótulo "wip" não entram no resumo diário de pendências.',
          sourceRun: null,
          sourceVersionNumber: 1,
        }),
      ],
    ],
  ]);
}
