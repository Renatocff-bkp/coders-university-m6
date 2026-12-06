import { spawn } from 'node:child_process';

import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import { envValue, truncateOutput, type ToolEnv } from './tool-catalog.js';

export const DEFAULT_SHELL_TIMEOUT_MS = 30_000;

/** Metacaracteres que encadeiam ou substituem comandos no shell. */
const SHELL_CHAINING = /[;&|`<>\n\r]|\$\(/;

export interface ShellResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export type ShellRunner = (
  command: string,
  options: { cwd?: string; timeoutMs: number; signal?: AbortSignal },
) => Promise<ShellResult>;

export interface ShellToolConfig {
  enabled: boolean;
  cwd?: string;
  timeoutMs: number;
  /** Primeiro token permitido (ex.: `git`, `ls`). Vazio = qualquer comando. */
  allowedCommands: string[];
}

/**
 * Lê a configuração do ambiente. A tool vem desligada: executar comandos no
 * servidor exige `SHELL_TOOL_ENABLED=true` explícito.
 */
export function loadShellToolConfig(env: ToolEnv): ShellToolConfig {
  const timeout = Number(envValue(env, 'SHELL_TOOL_TIMEOUT_MS'));
  return {
    enabled: envValue(env, 'SHELL_TOOL_ENABLED') === 'true',
    cwd: envValue(env, 'SHELL_TOOL_CWD'),
    timeoutMs:
      Number.isSafeInteger(timeout) && timeout > 0
        ? timeout
        : DEFAULT_SHELL_TIMEOUT_MS,
    allowedCommands: (envValue(env, 'SHELL_TOOL_ALLOWED_COMMANDS') ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  };
}

/** Motivo de recusa do comando, ou `null` se ele pode rodar. */
export function shellRefusal(
  command: string,
  config: ShellToolConfig,
): string | null {
  if (!config.enabled) {
    return 'A tool de comandos está desligada na API (SHELL_TOOL_ENABLED).';
  }
  const trimmed = command.trim();
  if (trimmed === '') {
    return 'Informe um comando.';
  }
  if (config.allowedCommands.length > 0) {
    if (SHELL_CHAINING.test(trimmed)) {
      return 'Com a lista de comandos permitidos ativa, encadear comandos, redirecionar ou usar substituição não é permitido.';
    }
    const program = trimmed.split(/\s+/, 1)[0];
    if (!config.allowedCommands.includes(program)) {
      return `Comando "${program}" não permitido. Permitidos: ${config.allowedCommands.join(', ')}.`;
    }
  }
  return null;
}

/** Executa o comando no shell do sistema, com timeout e saída limitada. */
export const runShell: ShellRunner = (command, { cwd, timeoutMs, signal }) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      windowsHide: true,
      timeout: timeoutMs,
      signal,
      env: process.env,
    });
    let stdout = '';
    let stderr = '';
    const limit = 200_000;
    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < limit) stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < limit) stderr += chunk.toString();
    });
    child.on('error', (error) => {
      if (error.name === 'AbortError') {
        resolve({ exitCode: null, stdout, stderr, timedOut: true });
      } else {
        reject(error);
      }
    });
    child.on('close', (code, killSignal) => {
      resolve({
        exitCode: code,
        stdout,
        stderr,
        timedOut: code === null && killSignal === 'SIGTERM',
      });
    });
  });

export function createShellTool(
  config: ShellToolConfig,
  runner: ShellRunner = runShell,
) {
  return createTool({
    id: 'shell',
    description:
      'Executa um comando no sistema operacional do servidor da API e devolve a saída (stdout/stderr) e o código de saída.',
    inputSchema: z.object({
      command: z.string().min(1).describe('Comando a executar no shell'),
    }),
    execute: async ({ command }, context) => {
      const refusal = shellRefusal(command, config);
      if (refusal) {
        return { ok: false, error: refusal };
      }
      try {
        const result = await runner(command.trim(), {
          cwd: config.cwd,
          timeoutMs: config.timeoutMs,
          signal: context?.abortSignal,
        });
        return {
          ok: result.exitCode === 0,
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          stdout: truncateOutput(result.stdout),
          stderr: truncateOutput(result.stderr),
        };
      } catch (error) {
        return {
          ok: false,
          error: `Falha ao executar o comando: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    },
  });
}
