import { Module } from '@nestjs/common';
import { Mastra } from '@mastra/core/mastra';

import { AgentFactory } from './agent.factory.js';
import { AgentRegistry } from './agent.registry.js';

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
  ],
  exports: [Mastra, AgentFactory, AgentRegistry],
})
export class MastraModule {}
