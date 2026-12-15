// Contrato da API de memória (spec 004). Sem Zod: fica no bundle inicial.

export interface AgentMemory {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  /** Execução que gravou a memória; nula se ela foi apagada. */
  sourceRun: { id: string } | null;
  /** Versão do agente usada por essa execução. */
  sourceVersionNumber: number | null;
}

export interface AgentMemoryPage {
  items: AgentMemory[];
  total: number;
  limit: number;
  offset: number;
}
