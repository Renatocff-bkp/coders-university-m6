import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
  UseFilters,
  UsePipes,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { AgentErrorsFilter } from '../../../../agents/interfaces/http/internal/agent-errors.filter.js';
import { errorResponseSchema } from '../../../../agents/interfaces/http/internal/dto/agent-response.dto.js';
import { InternalValidationPipe } from '../../../../agents/interfaces/http/internal/validation.js';
import { MemoryService } from '../../../memory.service.js';
import {
  agentIdSchema,
  memoryIdSchema,
  pageQuerySchema,
  type PageQueryDto,
} from './dto/memory-request.dto.js';
import {
  memoryPageResponseSchema,
  type MemoryPageResponse,
} from './dto/memory-response.dto.js';
import { MemoryErrorsFilter } from './memory-errors.filter.js';
import { presentMemoryPage } from './memory.presenter.js';

const errorResponse = { standardSchema: errorResponseSchema };

@ApiTags('memories')
@ApiBadRequestResponse({ ...errorResponse, description: 'Entrada inválida' })
@Controller('agents/:id/memories')
@UsePipes(InternalValidationPipe)
@UseFilters(AgentErrorsFilter, MemoryErrorsFilter)
export class MemoryController {
  constructor(private readonly memories: MemoryService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista as memórias de longo prazo do agente (mais nova primeiro)',
  })
  @ApiOkResponse({ standardSchema: memoryPageResponseSchema })
  @ApiNotFoundResponse(errorResponse)
  async list(
    @Param('id', { schema: agentIdSchema }) agentId: string,
    @Query({ schema: pageQuerySchema }) query: PageQueryDto,
  ): Promise<MemoryPageResponse> {
    return presentMemoryPage(await this.memories.list(agentId, query));
  }

  @Delete(':memoryId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Esquece uma memória do agente' })
  @ApiNoContentResponse({ description: 'Memória apagada' })
  @ApiNotFoundResponse(errorResponse)
  async remove(
    @Param('id', { schema: agentIdSchema }) agentId: string,
    @Param('memoryId', { schema: memoryIdSchema }) memoryId: string,
  ): Promise<void> {
    await this.memories.remove(agentId, memoryId);
  }
}
