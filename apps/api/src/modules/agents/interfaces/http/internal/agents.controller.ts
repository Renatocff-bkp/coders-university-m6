import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseFilters,
  UsePipes,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { AgentsService } from '../../../agents.service.js';
import { AgentErrorsFilter } from './agent-errors.filter.js';
import {
  presentAgent,
  presentAgentPage,
  presentVersion,
  presentVersionPage,
} from './agent.presenter.js';
import {
  agentIdSchema,
  createAgentSchema,
  listAgentsQuerySchema,
  pageQuerySchema,
  updateAgentSchema,
  versionNumberSchema,
  type CreateAgentDto,
  type ListAgentsQueryDto,
  type PageQueryDto,
  type UpdateAgentDto,
} from './dto/agent-request.dto.js';
import {
  agentPageResponseSchema,
  agentResponseSchema,
  agentVersionPageResponseSchema,
  agentVersionResponseSchema,
  errorResponseSchema,
  type AgentPageResponse,
  type AgentResponse,
  type AgentVersionPageResponse,
  type AgentVersionResponse,
} from './dto/agent-response.dto.js';
import { InternalValidationPipe } from './validation.js';

const badRequest = { standardSchema: errorResponseSchema };
const notFound = { standardSchema: errorResponseSchema };
const conflict = { standardSchema: errorResponseSchema };

@ApiTags('agents')
@ApiBadRequestResponse({ ...badRequest, description: 'Entrada inválida' })
@Controller('agents')
@UsePipes(InternalValidationPipe)
@UseFilters(AgentErrorsFilter)
export class AgentsController {
  constructor(private readonly agents: AgentsService) {}

  @Post()
  @ApiOperation({ summary: 'Cria um agente' })
  @ApiCreatedResponse({ standardSchema: agentResponseSchema })
  @ApiConflictResponse({ ...conflict, description: 'Nome já usado' })
  async create(
    @Body({ schema: createAgentSchema }) body: CreateAgentDto,
  ): Promise<AgentResponse> {
    return presentAgent(await this.agents.create(body));
  }

  @Get()
  @ApiOperation({ summary: 'Lista agentes (paginado)' })
  @ApiOkResponse({ standardSchema: agentPageResponseSchema })
  async list(
    @Query({ schema: listAgentsQuerySchema }) query: ListAgentsQueryDto,
  ): Promise<AgentPageResponse> {
    return presentAgentPage(await this.agents.list(query));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalha um agente (ativo ou arquivado)' })
  @ApiOkResponse({ standardSchema: agentResponseSchema })
  @ApiNotFoundResponse(notFound)
  async get(
    @Param('id', { schema: agentIdSchema }) id: string,
  ): Promise<AgentResponse> {
    return presentAgent(await this.agents.get(id));
  }

  @Get(':id/versions')
  @ApiOperation({
    summary: 'Lista as versões de um agente (mais nova primeiro)',
  })
  @ApiOkResponse({ standardSchema: agentVersionPageResponseSchema })
  @ApiNotFoundResponse(notFound)
  async listVersions(
    @Param('id', { schema: agentIdSchema }) id: string,
    @Query({ schema: pageQuerySchema }) query: PageQueryDto,
  ): Promise<AgentVersionPageResponse> {
    return presentVersionPage(await this.agents.listVersions(id, query));
  }

  @Get(':id/versions/:number')
  @ApiOperation({ summary: 'Detalha uma versão de um agente' })
  @ApiOkResponse({ standardSchema: agentVersionResponseSchema })
  @ApiNotFoundResponse(notFound)
  async getVersion(
    @Param('id', { schema: agentIdSchema }) id: string,
    @Param('number', { schema: versionNumberSchema }) number: number,
  ): Promise<AgentVersionResponse> {
    return presentVersion(await this.agents.getVersion(id, number));
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edita um agente ativo' })
  @ApiOkResponse({ standardSchema: agentResponseSchema })
  @ApiNotFoundResponse(notFound)
  @ApiConflictResponse({
    ...conflict,
    description: 'Nome já usado ou agente arquivado',
  })
  async update(
    @Param('id', { schema: agentIdSchema }) id: string,
    @Body({ schema: updateAgentSchema }) body: UpdateAgentDto,
  ): Promise<AgentResponse> {
    return presentAgent(await this.agents.update(id, body));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Arquiva um agente (idempotente)' })
  @ApiNoContentResponse({ description: 'Arquivado' })
  @ApiNotFoundResponse(notFound)
  async archive(
    @Param('id', { schema: agentIdSchema }) id: string,
  ): Promise<void> {
    await this.agents.archive(id);
  }
}
