// Catálogo das tools que um agente pode habilitar. Incluir uma tool é criar a
// fábrica dela em `agent-tools.ts` e registrar o id aqui (e no espelho do web,
// apps/web/src/features/agents/tools.ts).

export const AGENT_TOOL_IDS = [
  'cursor',
  'shell',
  'google_search',
  'knowledge_search',
] as const;
export type AgentToolId = (typeof AGENT_TOOL_IDS)[number];

const toolIds: ReadonlySet<string> = new Set(AGENT_TOOL_IDS);

export function isAgentToolId(id: string): id is AgentToolId {
  return toolIds.has(id);
}

/** Ids únicos, na ordem do catálogo (a comparação de versões depende disso). */
export function normalizeToolIds(ids: readonly string[]): string[] {
  const wanted = new Set(ids);
  const known = AGENT_TOOL_IDS.filter((id) => wanted.has(id));
  const unknown = [...wanted].filter((id) => !isAgentToolId(id)).sort();
  return [...known, ...unknown];
}

/** Limite de caracteres devolvidos ao modelo por chamada de tool. */
export const TOOL_OUTPUT_LIMIT = 20_000;

export function truncateOutput(
  text: string,
  limit = TOOL_OUTPUT_LIMIT,
): string {
  return text.length > limit
    ? `${text.slice(0, limit)}\n… [saída truncada em ${limit} caracteres]`
    : text;
}

export type ToolEnv = Record<string, string | undefined>;

export function envValue(env: ToolEnv, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}
