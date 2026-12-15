// Tipos de domínio da memória de longo prazo dos agentes (spec 004).

export interface MemoryRecord {
  id: string;
  agentId: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
  /** Run que gravou a memória; nula se foi apagada. */
  sourceRunId: string | null;
  /** Número da versão do agente na época; nulo se não há mais. */
  sourceVersionNumber: number | null;
}

export interface MemoryPage {
  items: MemoryRecord[];
  total: number;
  limit: number;
  offset: number;
}

/** Uma memória gravada por uma Run, para a página da Run. */
export interface RunMemory {
  id: string;
  content: string;
}

export interface MemoryConfig {
  /** Quantas memórias recentes entram na percepção, no máximo. */
  recentLimit: number;
  /** Teto de caracteres do conjunto injetado na percepção. */
  recentChars: number;
  /** Quantas memórias um agente pode ter. */
  maxItems: number;
}

/** De onde veio a gravação (uma Run de uma versão). */
export interface MemorySource {
  runId: string;
  versionId: string;
}

export type SaveResult =
  { kind: 'saved'; id: string; duplicate: boolean } | { kind: 'limit' };

export type ResolveResult =
  { kind: 'found'; id: string } | { kind: 'missing' } | { kind: 'ambiguous' };
