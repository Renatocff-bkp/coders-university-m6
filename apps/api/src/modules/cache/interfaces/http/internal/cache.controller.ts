import {
  Controller,
  Delete,
  Get,
  Inject,
  Query,
  UsePipes,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { CACHE, type Cache } from '../../../../../shared/cache/cache-port.js';
import { errorResponseSchema } from '../../../../agents/interfaces/http/internal/dto/agent-response.dto.js';
import { InternalValidationPipe } from '../../../../agents/interfaces/http/internal/validation.js';
import { presentCacheStatus, presentClearResult } from './cache.presenter.js';
import {
  clearCacheQuerySchema,
  type ClearCacheQueryDto,
} from './dto/cache-request.dto.js';
import {
  cacheStatusResponseSchema,
  clearCacheResponseSchema,
  type CacheStatusResponse,
  type ClearCacheResponse,
} from './dto/cache-response.dto.js';

/** Operação do cache em duas camadas (spec 006, RF8/RF9). */
@ApiTags('cache')
@Controller('cache')
@UsePipes(InternalValidationPipe)
export class CacheController {
  constructor(@Inject(CACHE) private readonly cache: Cache) {}

  @Get('status')
  @ApiOperation({
    summary: 'Estado das camadas do cache, entradas e hits/misses da instância',
  })
  @ApiOkResponse({ standardSchema: cacheStatusResponseSchema })
  async status(): Promise<CacheStatusResponse> {
    return presentCacheStatus(await this.cache.status());
  }

  @Delete()
  @ApiOperation({
    summary: 'Esvazia o cache (um namespace ou tudo) no Redis e no Postgres',
  })
  @ApiOkResponse({ standardSchema: clearCacheResponseSchema })
  @ApiBadRequestResponse({
    standardSchema: errorResponseSchema,
    description: 'Namespace desconhecido',
  })
  async clear(
    @Query({ schema: clearCacheQuerySchema }) query: ClearCacheQueryDto,
  ): Promise<ClearCacheResponse> {
    return presentClearResult(await this.cache.clear(query.namespace));
  }
}
