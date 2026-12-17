// Regras puras de execuções (spec 002): entradas padrão, prévias e mensagens.
import type { AgentRunErrorCategory } from '../../shared/mastra/agent-runner.js';
import { PROVIDER_LABELS, providerOf } from '../../shared/mastra/models.js';
import type { RunnableReason } from '../agents/agent.types.js';

export const MAX_INPUT_LENGTH = 20_000;
export const PREVIEW_LENGTH = 160;

export const DEFAULT_MANUAL_INPUT =
  'Execute sua tarefa conforme as suas instruções.';

export const INTERRUPTED_MESSAGE =
  'A execução foi interrompida (a API reiniciou ou a instância caiu).';
/** Planejamento sem plano (spec 007): as voltas acabaram e nada foi executado. */
export const NO_PLAN_MESSAGE = 'O agente não propôs um plano.';

const PROVIDER_ERROR_MESSAGES: Record<
  Exclude<AgentRunErrorCategory, 'timeout'>,
  string
> = {
  auth: 'O provedor recusou a chave configurada.',
  rate_limit: 'O provedor limitou as requisições. Tente mais tarde.',
  unavailable: 'O provedor está indisponível no momento.',
  unknown: 'Erro ao chamar o provedor do modelo.',
};

/** Entrada manual: `trim`; vazia ou ausente vira a mensagem padrão (RF6). */
export function resolveManualInput(input: string | undefined): string {
  const trimmed = input?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : DEFAULT_MANUAL_INPUT;
}

/** Trunca ao minuto, em UTC (RF9). */
export function truncateToMinute(date: Date): Date {
  const truncated = new Date(date.getTime());
  truncated.setUTCSeconds(0, 0);
  return truncated;
}

/** "Execução agendada de 07/12/2026 09:00 (America/Sao_Paulo)." (RF9). */
export function cronInput(scheduledFor: Date, timezone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: timezone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(scheduledFor)
      .map((part) => [part.type, part.value]),
  );
  return `Execução agendada de ${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute} (${timezone}).`;
}

/**
 * Entrada da Run disparada pelo trigger `agent`: a saída da Run anterior,
 * limitada a `MAX_INPUT_LENGTH`. Saída vazia vira a mensagem padrão.
 */
export function agentTriggerInput(output: string | null): string {
  const trimmed = output?.trim() ?? '';
  if (trimmed.length === 0) {
    return DEFAULT_MANUAL_INPUT;
  }
  return trimmed.length > MAX_INPUT_LENGTH
    ? trimmed.slice(0, MAX_INPUT_LENGTH)
    : trimmed;
}

/**
 * Até 160 caracteres (RF16). Mantém as quebras de linha (no máximo uma linha
 * em branco seguida) para a tela entender o markdown; ela mostra numa linha só.
 */
export function preview(text: string): string;
export function preview(text: string | null): string | null;
export function preview(text: string | null): string | null {
  if (text === null) {
    return null;
  }
  const flat = compactLines(text);
  return flat.length > PREVIEW_LENGTH
    ? `${flat.slice(0, PREVIEW_LENGTH - 1)}…`
    : flat;
}

/** Espaços colapsados em cada linha e no máximo uma linha em branco seguida. */
function compactLines(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Mensagem de recusa por motivo (RF7), exceto `archived` (erro da 001). */
export function refusalMessage(
  reason: Exclude<RunnableReason, 'archived'>,
  model: string,
): string {
  switch (reason) {
    case 'endpoint_disabled':
      return 'A execução manual está desligada para este agente.';
    case 'model_not_allowed':
      return 'O modelo deste agente não está mais disponível. Escolha outro antes de executar.';
    case 'provider_key_missing': {
      const provider = providerOf(model);
      const label = provider ? PROVIDER_LABELS[provider] : model;
      return `A chave do provedor ${label} não está configurada na API.`;
    }
  }
}

/** "A execução passou do tempo limite de 5 minutos." (RF14). */
export function timeoutMessage(timeoutMs: number): string {
  const minutes = timeoutMs / 60_000;
  if (Number.isInteger(minutes) && minutes >= 1) {
    return `A execução passou do tempo limite de ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}.`;
  }
  const seconds = Math.max(1, Math.round(timeoutMs / 1_000));
  return `A execução passou do tempo limite de ${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}.`;
}

/** Mensagem segura por categoria de erro do provedor (RNF3). */
export function runErrorMessage(
  category: AgentRunErrorCategory,
  timeoutMs: number,
): string {
  return category === 'timeout'
    ? timeoutMessage(timeoutMs)
    : PROVIDER_ERROR_MESSAGES[category];
}
