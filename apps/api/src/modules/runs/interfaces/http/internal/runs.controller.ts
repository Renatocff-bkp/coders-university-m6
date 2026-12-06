import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseFilters,
  UsePipes,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';

import { AgentErrorsFilter } from '../../../../agents/interfaces/http/internal/agent-errors.filter.js';
import { errorResponseSchema } from '../../../../agents/interfaces/http/internal/dto/agent-response.dto.js';
import { InternalValidationPipe } from '../../../../agents/interfaces/http/internal/validation.js';
import { RunsService } from '../../../runs.service.js';
import {
  agentIdSchema,
  createRunSchema,
  pageQuerySchema,
  runIdSchema,
  type CreateRunDto,
  type PageQueryDto,
} from './dto/run-request.dto.js';
import {
  runPageResponseSchema,
  runResponseSchema,
  runSummaryResponseSchema,
  type RunPageResponse,
  type RunResponse,
  type RunSummaryResponse,
} from './dto/run-response.dto.js';
import { RunErrorsFilter } from './run-errors.filter.js';
import {
  presentRun,
  presentRunPage,
  presentRunSummary,
} from './run.presenter.js';

const errorResponse = { standardSchema: errorResponseSchema };

@ApiTags('runs')
@ApiBadRequestResponse({ ...errorResponse, description: 'Entrada inválida' })
@Controller()
@UsePipes(InternalValidationPipe)
@UseFilters(AgentErrorsFilter, RunErrorsFilter)
export class RunsController {
  constructor(private readonly runs: RunsService) {}

  @Post('agents/:id/runs')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Executa um agente (assíncrono: a Run nasce na fila)',
  })
  @ApiAcceptedResponse({ standardSchema: runSummaryResponseSchema })
  @ApiNotFoundResponse(errorResponse)
  @ApiConflictResponse({ ...errorResponse, description: 'Agente arquivado' })
  @ApiUnprocessableEntityResponse({
    ...errorResponse,
    description:
      'Execução manual desligada, modelo indisponível ou chave do provedor ausente',
  })
  async create(
    @Param('id', { schema: agentIdSchema }) agentId: string,
    @Body({ schema: createRunSchema }) body: CreateRunDto,
  ): Promise<RunSummaryResponse> {
    return presentRunSummary(
      await this.runs.createManual(agentId, body?.input),
    );
  }

  @Get('agents/:id/runs')
  @ApiOperation({
    summary: 'Lista as execuções de um agente (mais nova primeiro)',
  })
  @ApiOkResponse({ standardSchema: runPageResponseSchema })
  @ApiNotFoundResponse(errorResponse)
  async list(
    @Param('id', { schema: agentIdSchema }) agentId: string,
    @Query({ schema: pageQuerySchema }) query: PageQueryDto,
  ): Promise<RunPageResponse> {
    return presentRunPage(await this.runs.list(agentId, query));
  }

  @Get('runs/:id')
  @ApiOperation({
    summary: 'Detalha uma execução, com entrada, saída e passos',
  })
  @ApiOkResponse({ standardSchema: runResponseSchema })
  @ApiNotFoundResponse(errorResponse)
  async get(
    @Param('id', { schema: runIdSchema }) runId: string,
  ): Promise<RunResponse> {
    return presentRun(await this.runs.get(runId));
  }
}
