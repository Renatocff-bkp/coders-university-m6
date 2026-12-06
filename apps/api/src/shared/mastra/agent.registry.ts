import { Injectable } from '@nestjs/common';
import type { Agent } from '@mastra/core/agent';
import { Mastra } from '@mastra/core/mastra';

import { AgentFactory } from './agent.factory.js';

/** Agente da Mastra pronto para execução, como o resto da API o enxerga. */
export type RuntimeAgent = Agent;

/** Uma versão salva de um agente, com o necessário para montar o `Agent`. */
export interface RegistrableVersion {
  agentId: string;
  versionId: string;
  name: string;
  instructions: string;
  model: string;
}

/**
 * Registro das versões de agentes na instância `Mastra` do processo.
 *
 * O Postgres é a fonte da verdade; o registro é um cache em memória preenchido
 * sob demanda. A chave é o `id` da versão: como a versão é imutável (spec 002),
 * uma entrada nunca fica desatualizada e cada instância da API converge
 * sozinha. Arquivar o agente remove todas as versões dele.
 */
@Injectable()
export class AgentRegistry {
  private readonly versionsByAgent = new Map<string, Set<string>>();

  constructor(
    private readonly mastra: Mastra,
    private readonly factory: AgentFactory,
  ) {}

  resolve(version: RegistrableVersion): RuntimeAgent {
    const versions = this.versionsByAgent.get(version.agentId) ?? new Set();
    if (!versions.has(version.versionId)) {
      this.mastra.addAgent(
        this.factory.build({
          id: version.versionId,
          name: version.name,
          instructions: version.instructions,
          model: version.model,
        }),
        version.versionId,
      );
      versions.add(version.versionId);
      this.versionsByAgent.set(version.agentId, versions);
    }
    return this.mastra.getAgentById(version.versionId);
  }

  /** Tira todas as versões do agente do registro (ex.: ao arquivar). */
  evictAgent(agentId: string): number {
    const versions = this.versionsByAgent.get(agentId);
    if (!versions) {
      return 0;
    }
    for (const versionId of versions) {
      this.mastra.removeAgent(versionId);
    }
    this.versionsByAgent.delete(agentId);
    return versions.size;
  }

  has(versionId: string): boolean {
    for (const versions of this.versionsByAgent.values()) {
      if (versions.has(versionId)) {
        return true;
      }
    }
    return false;
  }
}
