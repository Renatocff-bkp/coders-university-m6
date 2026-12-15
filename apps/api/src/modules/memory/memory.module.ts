import { Module } from '@nestjs/common';

import { AgentsModule } from '../agents/agents.module.js';
import { loadMemoryConfig, MEMORY_CONFIG } from './memory.config.js';
import { MemoryRepository } from './memory.repository.js';
import { MemoryService } from './memory.service.js';

/** Domínio da memória dos agentes (spec 004). Interfaces importam este módulo. */
@Module({
  imports: [AgentsModule],
  providers: [
    // Lida no boot: valor inválido derruba a API com mensagem clara.
    { provide: MEMORY_CONFIG, useFactory: () => loadMemoryConfig() },
    MemoryRepository,
    MemoryService,
  ],
  exports: [MemoryService],
})
export class MemoryModule {}
