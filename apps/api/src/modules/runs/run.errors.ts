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

/** Respostas para uma Run que não está esperando o usuário (`409`). */
export class RunNotWaitingError extends RunDomainError {
  constructor(readonly runId: string) {
    super('Esta execução não está esperando respostas.');
  }
}

/** Respostas que não fecham com as perguntas pendentes (`400`). */
export class RunAnswersInvalidError extends RunDomainError {}

/** Decisão sobre o plano de uma Run que não aguarda aprovação (`409`, spec 007). */
export class RunNotWaitingApprovalError extends RunDomainError {
  constructor(readonly runId: string) {
    super('Esta execução não está aguardando aprovação.');
  }
}

/** Decisão inválida (ex.: ajustes sem comentário) (`400`, spec 007). */
export class RunApprovalInvalidError extends RunDomainError {}

/** Mais pedidos de ajuste que o limite da Run (`422`, spec 007). */
export class RunPlanRoundsExceededError extends RunDomainError {
  constructor(readonly maxRounds: number) {
    super('Limite de revisões atingido: aprove ou cancele.');
  }
}
