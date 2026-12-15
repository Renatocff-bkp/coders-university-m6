import { Module } from '@nestjs/common';

import { AgentErrorsFilter } from '../../../../agents/interfaces/http/internal/agent-errors.filter.js';
import { InternalValidationPipe } from '../../../../agents/interfaces/http/internal/validation.js';
import { MemoryModule } from '../../../memory.module.js';
import { MemoryErrorsFilter } from './memory-errors.filter.js';
import { MemoryController } from './memory.controller.js';

/** API HTTP interna da memória (consumida pela apps/web). */
@Module({
  imports: [MemoryModule],
  controllers: [MemoryController],
  providers: [AgentErrorsFilter, MemoryErrorsFilter, InternalValidationPipe],
})
export class MemoryInternalHttpModule {}
