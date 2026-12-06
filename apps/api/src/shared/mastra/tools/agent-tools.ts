import { createCursorTool, loadCursorToolConfig } from './cursor.tool.js';
import {
  createGoogleSearchTool,
  loadGoogleSearchConfig,
} from './google-search.tool.js';
import { createShellTool, loadShellToolConfig } from './shell.tool.js';
import {
  isAgentToolId,
  type AgentToolId,
  type ToolEnv,
} from './tool-catalog.js';

type AgentTool =
  | ReturnType<typeof createCursorTool>
  | ReturnType<typeof createShellTool>
  | ReturnType<typeof createGoogleSearchTool>;

const FACTORIES: Record<AgentToolId, (env: ToolEnv) => AgentTool> = {
  cursor: (env) => createCursorTool(loadCursorToolConfig(env)),
  shell: (env) => createShellTool(loadShellToolConfig(env)),
  google_search: (env) => createGoogleSearchTool(loadGoogleSearchConfig(env)),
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
): Record<string, AgentTool> {
  const tools: Record<string, AgentTool> = {};
  for (const id of ids) {
    if (isAgentToolId(id)) {
      tools[id] = FACTORIES[id](env);
    }
  }
  return tools;
}
