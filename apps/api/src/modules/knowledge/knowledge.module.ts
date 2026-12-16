import { Module } from '@nestjs/common';

import { VectorStoreModule } from '../../shared/vector-store/vector-store.module.js';
import { IndexReconciler } from './index.reconciler.js';
import { IngestionExecutor } from './ingestion.executor.js';
import { IngestionPipeline } from './ingestion.pipeline.js';
import { IngestionSweeper } from './ingestion.sweeper.js';
import { KNOWLEDGE_CONFIG, loadKnowledgeConfig } from './knowledge.config.js';
import { KnowledgeRepository } from './knowledge.repository.js';
import { KnowledgeService } from './knowledge.service.js';

/**
 * Domínio da base de conhecimento (spec 005). Não depende de `agents` nem de
 * `runs`; eles importam este módulo (I4). Interfaces importam este módulo.
 */
@Module({
  imports: [VectorStoreModule],
  providers: [
    // Lida no boot: valor inválido derruba a API com mensagem clara.
    { provide: KNOWLEDGE_CONFIG, useFactory: () => loadKnowledgeConfig() },
    KnowledgeRepository,
    IngestionPipeline,
    IngestionExecutor,
    IngestionSweeper,
    IndexReconciler,
    KnowledgeService,
  ],
  exports: [
    KnowledgeService,
    IngestionExecutor,
    IndexReconciler,
    IngestionSweeper,
    KNOWLEDGE_CONFIG,
  ],
})
export class KnowledgeModule {}
