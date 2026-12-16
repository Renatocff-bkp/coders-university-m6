import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';

import { InternalValidationPipe } from '../../../../agents/interfaces/http/internal/validation.js';
import {
  KNOWLEDGE_CONFIG,
  type KnowledgeConfig,
} from '../../../knowledge.config.js';
import { KnowledgeModule } from '../../../knowledge.module.js';
import { KnowledgeErrorsFilter } from './knowledge-errors.filter.js';
import { KnowledgeController } from './knowledge.controller.js';
import { UploadErrorsFilter } from './upload-errors.filter.js';

/** API HTTP interna da base de conhecimento (consumida pela apps/web). */
@Module({
  imports: [
    KnowledgeModule,
    // Upload só em memória (RNF1, I11): sem `dest`/`storage`, o multer usa
    // o armazenamento em memória e nada vai para o disco.
    MulterModule.registerAsync({
      imports: [KnowledgeModule],
      inject: [KNOWLEDGE_CONFIG],
      useFactory: (config: KnowledgeConfig) => ({
        limits: {
          fileSize: config.maxFileBytes,
          files: config.maxFiles,
          fields: 5,
          parts: config.maxFiles + 5,
        },
      }),
    }),
  ],
  controllers: [KnowledgeController],
  providers: [
    KnowledgeErrorsFilter,
    UploadErrorsFilter,
    InternalValidationPipe,
  ],
})
export class KnowledgeInternalHttpModule {}
