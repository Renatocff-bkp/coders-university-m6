import { Injectable } from '@nestjs/common';
import { Agent } from '@mastra/core/agent';

/** Dados mínimos de um agente salvo para montar o `Agent` da Mastra. */
export interface AgentDefinition {
  id: string;
  name: string;
  instructions: string;
  model: string;
}

/**
 * Converte um agente salvo no Postgres em uma instância `Agent` da Mastra.
 * Não executa nada: a chave do provedor só é resolvida na chamada ao modelo.
 * Todo uso da Mastra fica atrás desta classe. Sem tools: quem as executa é o
 * loop do agente (src/shared/agent-loop), não a Mastra.
 */
@Injectable()
export class AgentFactory {
  build(agent: AgentDefinition): Agent {
    return new Agent({
      id: agent.id,
      name: agent.name,
      instructions: agent.instructions,
      model: agent.model,
    });
  }
}
