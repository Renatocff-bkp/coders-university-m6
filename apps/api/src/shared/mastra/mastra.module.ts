import { Module } from '@nestjs/common';
import { Mastra } from '@mastra/core/mastra';

import {
  AGENT_LOOP_CONFIG,
  loadAgentLoopConfig,
} from '../agent-loop/agent-loop.config.js';
import { AGENT_RUNNER } from './agent-runner.js';
import { AgentFactory } from './agent.factory.js';
import { AgentRegistry } from './agent.registry.js';
import { EMBEDDER } from '../knowledge/knowledge-ports.js';
import { LoopAgentRunner } from './loop-agent-runner.js';
import { MastraEmbedder } from './mastra-embedder.js';
import { ProviderKeys } from './provider-keys.js';

/** Uma instância `Mastra` por processo, sem storage nem servidor próprios. */
export function createMastra(): Mastra {
  // O log da API é o do Nest/Observe; o logger da Mastra fica desligado.
  return new Mastra({ logger: false });
}

@Module({
  providers: [
    { provide: Mastra, useFactory: createMastra },
    // Lida no boot: valor inválido derruba a API com mensagem clara.
    { provide: AGENT_LOOP_CONFIG, useFactory: () => loadAgentLoopConfig() },
    AgentFactory,
    AgentRegistry,
    ProviderKeys,
    { provide: AGENT_RUNNER, useClass: LoopAgentRunner },
    // Embeddings da base de conhecimento (spec 005). Modelo inválido derruba o boot.
    {
      provide: EMBEDDER,
      useFactory: () =>
        new MastraEmbedder({
          model: process.env.KNOWLEDGE_EMBEDDING_MODEL?.trim() || undefined,
        }),
    },
  ],
  exports: [
    Mastra,
    AgentFactory,
    AgentRegistry,
    ProviderKeys,
    AGENT_RUNNER,
    EMBEDDER,
  ],
})
export class MastraModule {}
