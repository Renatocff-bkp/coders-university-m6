import { Module } from '@nestjs/common';

import { AgentErrorsFilter } from '../../../../agents/interfaces/http/internal/agent-errors.filter.js';
import { InternalValidationPipe } from '../../../../agents/interfaces/http/internal/validation.js';
import { RunsModule } from '../../../runs.module.js';
import { RunErrorsFilter } from './run-errors.filter.js';
import { RunsController } from './runs.controller.js';

/** API HTTP interna de execuções (consumida pela apps/web). */
@Module({
  imports: [RunsModule],
  controllers: [RunsController],
  providers: [AgentErrorsFilter, RunErrorsFilter, InternalValidationPipe],
})
export class RunsInternalHttpModule {}
