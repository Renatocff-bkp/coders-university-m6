// Tools que um agente pode habilitar (espelha
// apps/api/src/shared/mastra/tools/tool-catalog.ts) com os textos da interface.

export interface ToolOption {
  id: string;
  label: string;
  description: string;
}

export const TOOLS = [
  {
    id: 'cursor',
    label: 'Cursor',
    description:
      'Delega tarefas de código a um agente do Cursor (Cursor SDK) no workspace configurado na API.',
  },
  {
    id: 'shell',
    label: 'Comandos do sistema',
    description:
      'Executa comandos no sistema operacional do servidor da API. Precisa ser liberada na API.',
  },
  {
    id: 'google_search',
    label: 'Busca no Google',
    description: 'Pesquisa na internet e devolve os primeiros resultados.',
  },
] as const satisfies readonly ToolOption[];

export type ToolId = (typeof TOOLS)[number]['id'];

export const TOOL_IDS = TOOLS.map((tool) => tool.id) as [ToolId, ...ToolId[]];

const byId: ReadonlyMap<string, ToolOption> = new Map(
  TOOLS.map((tool) => [tool.id, tool]),
);

export function findTool(id: string): ToolOption | undefined {
  return byId.get(id);
}

export function isKnownTool(id: string): id is ToolId {
  return byId.has(id);
}

/** Ids conhecidos, sem repetir, na ordem do catálogo (como a API grava). */
export function normalizeTools(ids: readonly string[]): ToolId[] {
  const wanted = new Set(ids);
  return TOOL_IDS.filter((id) => wanted.has(id));
}
