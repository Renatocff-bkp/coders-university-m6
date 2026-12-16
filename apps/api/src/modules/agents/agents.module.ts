import { Module } from '@nestjs/common';

import { MastraModule } from '../../shared/mastra/mastra.module.js';
import { KnowledgeModule } from '../knowledge/knowledge.module.js';

import { AgentsRepository } from './agents.repository.js';
import { AgentsService } from './agents.service.js';

/** Domínio de agentes. Interfaces (HTTP interna, futura pública) importam este módulo. */
@Module({
  imports: [MastraModule, KnowledgeModule],
  providers: [AgentsService, AgentsRepository],
  exports: [AgentsService],
})
export class AgentsModule {}
