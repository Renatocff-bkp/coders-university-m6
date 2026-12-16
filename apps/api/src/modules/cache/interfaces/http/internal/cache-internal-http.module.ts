import { Module } from '@nestjs/common';

import { InternalValidationPipe } from '../../../../agents/interfaces/http/internal/validation.js';
import { CacheController } from './cache.controller.js';

/**
 * API HTTP interna do cache (spec 006). Usa a porta `CACHE` do `CacheModule`
 * global; o módulo `cache` não tem domínio próprio (D6 do plano).
 */
@Module({
  controllers: [CacheController],
  providers: [InternalValidationPipe],
})
export class CacheInternalHttpModule {}
