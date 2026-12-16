import type { KnowledgeSearch } from '../../knowledge/knowledge-ports.js';
import { createCursorTool, loadCursorToolConfig } from './cursor.tool.js';
import {
  createGoogleSearchTool,
  loadGoogleSearchConfig,
} from './google-search.tool.js';
import { createKnowledgeSearchTool } from './knowledge-search.tool.js';
import { createShellTool, loadShellToolConfig } from './shell.tool.js';
import {
  isAgentToolId,
  type AgentToolId,
  type ToolEnv,
} from './tool-catalog.js';

type AgentTool =
  | ReturnType<typeof createCursorTool>
  | ReturnType<typeof createShellTool>
  | ReturnType<typeof createGoogleSearchTool>
  | ReturnType<typeof createKnowledgeSearchTool>;

/** Portas da execução que algumas tools usam (presas à Run/versão). */
export interface ToolPorts {
  /** Busca na base de conhecimento, presa às coleções da versão (spec 005). */
  knowledge?: KnowledgeSearch;
}

const FACTORIES: Record<
  AgentToolId,
  (env: ToolEnv, ports: ToolPorts) => AgentTool
> = {
  cursor: (env) => createCursorTool(loadCursorToolConfig(env)),
  shell: (env) => createShellTool(loadShellToolConfig(env)),
  google_search: (env) => createGoogleSearchTool(loadGoogleSearchConfig(env)),
  knowledge_search: (_env, ports) => createKnowledgeSearchTool(ports.knowledge),
};

/**
 * Monta as tools da Mastra para os ids habilitados numa versão. Ids fora do
 * catálogo (ex.: removidos depois) são ignorados. O ambiente é lido aqui, mas
 * cada tool responde com erro claro quando falta configuração, sem impedir a
 * execução do agente.
 */
export function buildAgentTools(
  ids: readonly string[],
  env: ToolEnv = process.env,
  ports: ToolPorts = {},
): Record<string, AgentTool> {
  const tools: Record<string, AgentTool> = {};
  for (const id of ids) {
    if (isAgentToolId(id)) {
      tools[id] = FACTORIES[id](env, ports);
    }
  }
  return tools;
}
