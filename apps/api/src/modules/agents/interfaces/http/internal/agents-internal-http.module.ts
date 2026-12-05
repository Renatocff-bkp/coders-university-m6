import { Module } from '@nestjs/common';

import { AgentsModule } from '../../../agents.module.js';
import { AgentErrorsFilter } from './agent-errors.filter.js';
import { AgentsController } from './agents.controller.js';
import { InternalValidationPipe } from './validation.js';

/** API HTTP interna de agentes (consumida pela apps/web). */
@Module({
  imports: [AgentsModule],
  controllers: [AgentsController],
  providers: [AgentErrorsFilter, InternalValidationPipe],
})
export class AgentsInternalHttpModule {}
