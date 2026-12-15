// Erros de domínio da memória. A tradução para HTTP fica em
// `interfaces/http/internal/memory-errors.filter.ts`.

export abstract class MemoryDomainError extends Error {
  override name = this.constructor.name;
}

export class MemoryNotFoundError extends MemoryDomainError {
  constructor() {
    super('Memória não encontrada');
  }
}
