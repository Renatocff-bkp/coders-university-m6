import { Module } from '@nestjs/common';

import { MastraModule } from '../../shared/mastra/mastra.module.js';
import { AgentsModule } from '../agents/agents.module.js';
import { KnowledgeModule } from '../knowledge/knowledge.module.js';
import { MemoryModule } from '../memory/memory.module.js';
import { RunSweeper } from './run-sweeper.js';
import { Clock, SystemClock } from './run.clock.js';
import { RunExecutor } from './run.executor.js';
import { RunScheduler } from './run.scheduler.js';
import { loadRunsConfig, RUNS_CONFIG } from './runs.config.js';
import { RunsRepository } from './runs.repository.js';
import { RunsService } from './runs.service.js';

/** Domínio de execuções (spec 002). Interfaces importam este módulo. */
@Module({
  imports: [AgentsModule, MemoryModule, MastraModule, KnowledgeModule],
  providers: [
    // Lida no boot: valor inválido derruba a API com mensagem clara (RNF8).
    { provide: RUNS_CONFIG, useFactory: () => loadRunsConfig() },
    { provide: Clock, useClass: SystemClock },
    RunsRepository,
    RunsService,
    RunExecutor,
    RunScheduler,
    RunSweeper,
  ],
  exports: [RunsService],
})
export class RunsModule {}
