import { Injectable } from '@nestjs/common';
import type { Agent } from '@mastra/core/agent';
import { Mastra } from '@mastra/core/mastra';

import { AgentFactory, type AgentDefinition } from './agent.factory.js';

/** Agente da Mastra pronto para execução, como o resto da API o enxerga. */
export type RuntimeAgent = Agent;

/** Agente salvo com a versão (`updatedAt`) usada para detectar edições. */
export interface RegistrableAgent extends AgentDefinition {
  updatedAt: Date;
}

/**
 * Registro dos agentes na instância `Mastra` do processo.
 *
 * O Postgres é a fonte da verdade; o registro é um cache em memória preenchido
 * sob demanda. `resolve` registra o agente na primeira vez e o substitui quando
 * o `updatedAt` salvo for mais novo que o registrado, então cada instância da
 * API converge sozinha para o estado do banco, sem precisar avisar as demais.
 */
@Injectable()
export class AgentRegistry {
  private readonly versions = new Map<string, number>();

  constructor(
    private readonly mastra: Mastra,
    private readonly factory: AgentFactory,
  ) {}

  resolve(agent: RegistrableAgent): RuntimeAgent {
    const version = agent.updatedAt.getTime();
    const registered = this.versions.get(agent.id);

    if (registered === undefined || registered < version) {
      if (registered !== undefined) {
        // `addAgent` recusa outra instância com a mesma chave.
        this.mastra.removeAgent(agent.id);
      }
      this.mastra.addAgent(this.factory.build(agent), agent.id);
      this.versions.set(agent.id, version);
    }

    return this.mastra.getAgentById(agent.id);
  }

  /** Tira o agente do registro (ex.: ao arquivar). Devolve se ele estava lá. */
  evict(id: string): boolean {
    this.versions.delete(id);
    return this.mastra.removeAgent(id);
  }

  has(id: string): boolean {
    return this.versions.has(id);
  }
}
