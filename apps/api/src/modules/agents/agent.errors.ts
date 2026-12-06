// Erros de domínio do contexto de agentes. A tradução para HTTP fica na camada
// de interface (ex.: `interfaces/http/internal/agent-errors.filter.ts`).

export interface ValidationIssue {
  /** Caminho do campo em notação de ponto; `''` quando não há campo específico. */
  path: string;
  message: string;
}

export abstract class AgentDomainError extends Error {
  override name = this.constructor.name;
}

export class AgentNotFoundError extends AgentDomainError {
  constructor(readonly agentId: string) {
    super('Agente não encontrado');
  }
}

export class AgentNameConflictError extends AgentDomainError {
  constructor() {
    super('Já existe um agente ativo com esse nome');
  }
}

export class AgentArchivedError extends AgentDomainError {
  constructor(readonly agentId: string) {
    super('Agente arquivado não pode ser editado');
  }
}

export class AgentValidationError extends AgentDomainError {
  constructor(readonly issues: readonly ValidationIssue[]) {
    super(issues.map((issue) => issue.message).join('; '));
  }
}

export class AgentVersionNotFoundError extends AgentDomainError {
  constructor(
    readonly agentId: string,
    readonly number: number,
  ) {
    super('Versão não encontrada');
  }
}
