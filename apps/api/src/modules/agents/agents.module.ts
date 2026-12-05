import { Module } from '@nestjs/common';

import { AgentsRepository } from './agents.repository.js';
import { AgentsService } from './agents.service.js';

/** Domínio de agentes. Interfaces (HTTP interna, futura pública) importam este módulo. */
@Module({
  providers: [AgentsService, AgentsRepository],
  exports: [AgentsService],
})
export class AgentsModule {}
