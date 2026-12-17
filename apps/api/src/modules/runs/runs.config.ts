// Configuração das execuções (RNF8), lida do ambiente e validada no boot.

export const RUNS_CONFIG = Symbol('RUNS_CONFIG');

export interface RunsConfig {
  /** Tempo máximo de uma execução, a partir de `started_at`. */
  timeoutMs: number;
  /** Execuções simultâneas por instância. */
  maxConcurrency: number;
  /**
   * Quantas Runs uma cadeia do trigger `agent` pode encadear depois da
   * primeira. Protege contra ciclos (A → B → A …).
   */
  maxChainDepth: number;
  /**
   * Quantas vezes, no máximo, quem revisa pode pedir ajustes no plano de uma
   * Run (spec 007). Depois, só aprovar ou cancelar.
   */
  maxPlanRounds: number;
  /** Liga os timers de cron e da varredura. Desligado nos testes (I5). */
  timersEnabled: boolean;
}

export const DEFAULT_RUN_TIMEOUT_MS = 300_000;
export const DEFAULT_RUN_MAX_CONCURRENCY = 4;
export const DEFAULT_RUN_MAX_CHAIN_DEPTH = 5;
export const DEFAULT_MAX_PLAN_ROUNDS = 3;

export function loadRunsConfig(
  env: Record<string, string | undefined> = process.env,
): RunsConfig {
  return {
    timeoutMs: positiveInt(env, 'RUN_TIMEOUT_MS', DEFAULT_RUN_TIMEOUT_MS),
    maxConcurrency: positiveInt(
      env,
      'RUN_MAX_CONCURRENCY',
      DEFAULT_RUN_MAX_CONCURRENCY,
    ),
    maxChainDepth: positiveInt(
      env,
      'RUN_MAX_CHAIN_DEPTH',
      DEFAULT_RUN_MAX_CHAIN_DEPTH,
    ),
    maxPlanRounds: positiveInt(
      env,
      'AGENT_LOOP_MAX_PLAN_ROUNDS',
      DEFAULT_MAX_PLAN_ROUNDS,
    ),
    timersEnabled: env.NODE_ENV !== 'test',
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
