import { z } from 'zod';

import type { ToolBox, ToolOutcome, ToolSpec } from '../../agent-loop/index.js';
import { buildAgentTools, type ToolPorts } from './agent-tools.js';
import type { ToolEnv } from './tool-catalog.js';

/** O mínimo de uma tool que o loop usa. */
export interface ExecutableTool {
  id: string;
  description: string;
  inputSchema?: unknown;
  execute?: (input: never, context: never) => unknown;
}

/**
 * Agir: executa as tools da versão chamando o `execute` de cada uma
 * diretamente, depois de validar a entrada no schema dela. Nunca lança:
 * tool desconhecida, entrada inválida ou exceção viram `ok: false`, para o
 * modelo poder corrigir na volta seguinte.
 */
export class AgentToolBox implements ToolBox {
  private readonly tools: Map<string, ExecutableTool>;

  constructor(tools: Record<string, ExecutableTool>) {
    this.tools = new Map(Object.entries(tools));
  }

  static fromIds(
    ids: readonly string[],
    env?: ToolEnv,
    ports?: ToolPorts,
  ): AgentToolBox {
    return new AgentToolBox(
      buildAgentTools(ids, env, ports) as unknown as Record<
        string,
        ExecutableTool
      >,
    );
  }

  specs(): ToolSpec[] {
    return [...this.tools.entries()].map(([id, tool]) => ({
      id,
      description: tool.description,
      inputSchema: toJsonSchema(tool.inputSchema),
    }));
  }

  async execute(
    id: string,
    input: unknown,
    signal: AbortSignal,
  ): Promise<ToolOutcome> {
    const tool = this.tools.get(id);
    if (!tool?.execute) {
      const known = [...this.tools.keys()].join(', ') || 'nenhuma';
      return {
        ok: false,
        error: `Ferramenta "${id}" não está disponível. Disponíveis: ${known}.`,
      };
    }

    let parsed: unknown = input;
    if (tool.inputSchema instanceof z.ZodType) {
      const result = tool.inputSchema.safeParse(input);
      if (!result.success) {
        return {
          ok: false,
          error: `Entrada inválida para "${id}": ${z.prettifyError(result.error)}`,
        };
      }
      parsed = result.data;
    }

    try {
      const output = await tool.execute(
        parsed as never,
        { abortSignal: signal } as never,
      );
      if (isFailure(output)) {
        return {
          ok: false,
          error:
            typeof output.error === 'string'
              ? output.error
              : `A ferramenta "${id}" informou falha.`,
          output,
        };
      }
      return { ok: true, output };
    } catch (error) {
      if (signal.aborted) throw error;
      return {
        ok: false,
        error: `A ferramenta "${id}" falhou: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
}

/** Nossas tools devolvem `{ ok: false, error }` quando falham. */
function isFailure(output: unknown): output is { ok: false; error?: unknown } {
  return (
    typeof output === 'object' &&
    output !== null &&
    (output as { ok?: unknown }).ok === false
  );
}

function toJsonSchema(schema: unknown): Record<string, unknown> {
  if (schema instanceof z.ZodType) {
    return z.toJSONSchema(schema) as Record<string, unknown>;
  }
  return { type: 'object' };
}
