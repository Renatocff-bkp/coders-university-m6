// Classificação dos erros do provedor do modelo (I8) em `AgentRunError`.
import {
  AgentRunError,
  maskSecrets,
  type AgentRunErrorCategory,
  type AgentRunResult,
} from './agent-runner.js';

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

/** Classifica o erro do provedor (I8) e devolve um `AgentRunError`. */
export function toRunError(
  error: unknown,
  signal?: AbortSignal,
  partial?: Partial<AgentRunResult>,
): AgentRunError {
  if (error instanceof AgentRunError) {
    return error;
  }
  return new AgentRunError(
    classify(error, signal),
    maskSecrets(describe(error)),
    partial,
  );
}

function classify(error: unknown, signal?: AbortSignal): AgentRunErrorCategory {
  if (signal?.aborted) {
    return 'timeout';
  }
  for (const item of causeChain(error)) {
    if (item.name === 'AbortError' || item.name === 'TimeoutError') {
      return 'timeout';
    }
    const status = numeric(item.statusCode) ?? numeric(item.status);
    if (status === 401 || status === 403) {
      return 'auth';
    }
    if (status === 429) {
      return 'rate_limit';
    }
    if (status !== undefined && status >= 500) {
      return 'unavailable';
    }
    if (typeof item.code === 'string' && NETWORK_CODES.has(item.code)) {
      return 'unavailable';
    }
  }
  return 'unknown';
}

interface ErrorLike {
  name?: unknown;
  message?: unknown;
  statusCode?: unknown;
  status?: unknown;
  code?: unknown;
  cause?: unknown;
}

function causeChain(error: unknown): ErrorLike[] {
  const chain: ErrorLike[] = [];
  let current: unknown = error;
  while (typeof current === 'object' && current !== null && chain.length < 5) {
    chain.push(current as ErrorLike);
    current = (current as ErrorLike).cause;
  }
  return chain;
}

function numeric(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function describe(error: unknown): string {
  return causeChain(error)
    .map((item) => {
      const name = typeof item.name === 'string' ? item.name : 'Error';
      const status = numeric(item.statusCode) ?? numeric(item.status);
      const message = typeof item.message === 'string' ? item.message : '';
      return `${name}${status ? ` (${status})` : ''}: ${message}`;
    })
    .join(' <- ')
    .slice(0, 2_000);
}
