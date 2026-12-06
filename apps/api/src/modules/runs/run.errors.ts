// Erros de domínio de execuções. A tradução para HTTP fica em
// `interfaces/http/internal/run-errors.filter.ts`.
import type { RunnableReason } from '../agents/agent.types.js';

export abstract class RunDomainError extends Error {
  override name = this.constructor.name;
}

export class RunNotFoundError extends RunDomainError {
  constructor(readonly runId: string) {
    super('Execução não encontrada');
  }
}

/** O agente não pode ser executado agora (RF7: `422`). */
export class RunRefusedError extends RunDomainError {
  constructor(
    readonly reason: Exclude<RunnableReason, 'archived'>,
    message: string,
  ) {
    super(message);
  }
}
