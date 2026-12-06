import { Module } from '@nestjs/common';
import { Mastra } from '@mastra/core/mastra';

import { AGENT_RUNNER } from './agent-runner.js';
import { AgentFactory } from './agent.factory.js';
import { AgentRegistry } from './agent.registry.js';
import { MastraAgentRunner } from './mastra-agent-runner.js';
import { ProviderKeys } from './provider-keys.js';

/** Uma instância `Mastra` por processo, sem storage nem servidor próprios. */
export function createMastra(): Mastra {
  // O log da API é o do Nest/Observe; o logger da Mastra fica desligado.
  return new Mastra({ logger: false });
}

@Module({
  providers: [
    { provide: Mastra, useFactory: createMastra },
    AgentFactory,
    AgentRegistry,
    ProviderKeys,
    { provide: AGENT_RUNNER, useClass: MastraAgentRunner },
  ],
  exports: [Mastra, AgentFactory, AgentRegistry, ProviderKeys, AGENT_RUNNER],
})
export class MastraModule {}
