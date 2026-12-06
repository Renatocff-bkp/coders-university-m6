import { Agent as CursorAgent } from '@cursor/sdk';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import { maskSecrets } from '../agent-runner.js';
import { envValue, truncateOutput, type ToolEnv } from './tool-catalog.js';

export const DEFAULT_CURSOR_MODEL = 'composer-2';

export interface CursorToolConfig {
  apiKey?: string;
  model: string;
  /** Diretório em que o agente local do Cursor trabalha. */
  cwd?: string;
}

export interface CursorRunOutput {
  status: string;
  result: string | null;
  error: string | null;
  durationMs: number | null;
}

/** Executa um prompt num agente do Cursor (injetável nos testes). */
export type CursorClient = (
  prompt: string,
  config: CursorToolConfig & { apiKey: string },
  signal?: AbortSignal,
) => Promise<CursorRunOutput>;

export function loadCursorToolConfig(env: ToolEnv): CursorToolConfig {
  return {
    apiKey: envValue(env, 'CURSOR_API_KEY'),
    model: envValue(env, 'CURSOR_MODEL') ?? DEFAULT_CURSOR_MODEL,
    cwd: envValue(env, 'CURSOR_WORKSPACE_DIR'),
  };
}

/**
 * Cliente real: cria um agente local do `@cursor/sdk`, envia o prompt, espera
 * o fim e fecha. Abortar o sinal cancela a run no Cursor.
 */
export const sdkCursorClient: CursorClient = async (prompt, config, signal) => {
  const agent = await CursorAgent.create({
    apiKey: config.apiKey,
    model: { id: config.model },
    local: { cwd: config.cwd ?? process.cwd() },
  });
  try {
    const run = await agent.send(prompt);
    const onAbort = () => void run.cancel().catch(() => undefined);
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const result = await run.wait();
      return {
        status: result.status,
        result: result.result ?? null,
        error: result.error?.message ?? null,
        durationMs: result.durationMs ?? null,
      };
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  } finally {
    agent.close();
  }
};

export function createCursorTool(
  config: CursorToolConfig,
  client: CursorClient = sdkCursorClient,
) {
  return createTool({
    id: 'cursor',
    description:
      'Delega uma tarefa de código a um agente do Cursor (via Cursor SDK), que pode ler e editar arquivos do workspace configurado, e devolve o resultado.',
    inputSchema: z.object({
      prompt: z
        .string()
        .min(1)
        .describe('Tarefa para o agente do Cursor, em linguagem natural'),
    }),
    execute: async ({ prompt }, context) => {
      if (!config.apiKey) {
        return {
          ok: false,
          error:
            'A tool do Cursor não está configurada na API (CURSOR_API_KEY).',
        };
      }
      try {
        const output = await client(
          prompt,
          { ...config, apiKey: config.apiKey },
          context?.abortSignal,
        );
        return {
          ok: output.status === 'finished',
          status: output.status,
          result: output.result === null ? null : truncateOutput(output.result),
          error: output.error,
          durationMs: output.durationMs,
        };
      } catch (error) {
        return {
          ok: false,
          error: `Falha ao chamar o Cursor: ${maskSecrets(error instanceof Error ? error.message : String(error))}`,
        };
      }
    },
  });
}
