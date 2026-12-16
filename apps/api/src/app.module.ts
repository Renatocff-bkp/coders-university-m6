import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { CacheInternalHttpModule } from './modules/cache/interfaces/http/internal/cache-internal-http.module.js';
import { AgentsInternalHttpModule } from './modules/agents/interfaces/http/internal/agents-internal-http.module.js';
import { KnowledgeInternalHttpModule } from './modules/knowledge/interfaces/http/internal/knowledge-internal-http.module.js';
import { MemoryInternalHttpModule } from './modules/memory/interfaces/http/internal/memory-internal-http.module.js';
import { RunsInternalHttpModule } from './modules/runs/interfaces/http/internal/runs-internal-http.module.js';
import { CacheModule } from './shared/cache/cache.module.js';
import { DatabaseModule } from './shared/database/database.module.js';
import { MastraModule } from './shared/mastra/mastra.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'api',
    }),
    DatabaseModule,
    CacheModule,
    MastraModule,
    AgentsInternalHttpModule,
    RunsInternalHttpModule,
    MemoryInternalHttpModule,
    KnowledgeInternalHttpModule,
    CacheInternalHttpModule,
  ],
})
export class AppModule {}
