import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseFilters,
  UseInterceptors,
  UsePipes,
  Body,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';

import { errorResponseSchema } from '../../../../agents/interfaces/http/internal/dto/agent-response.dto.js';
import {
  badRequestBody,
  InternalValidationPipe,
} from '../../../../agents/interfaces/http/internal/validation.js';
import {
  KNOWLEDGE_CONFIG,
  type KnowledgeConfig,
} from '../../../knowledge.config.js';
import { KnowledgeService } from '../../../knowledge.service.js';
import {
  createCollectionSchema,
  documentListQuerySchema,
  idSchema,
  pasteTextSchema,
  searchSchema,
  updateCollectionSchema,
  type CreateCollectionDto,
  type DocumentListQueryDto,
  type PasteTextDto,
  type SearchDto,
  type UpdateCollectionDto,
} from './dto/knowledge-request.dto.js';
import {
  collectionDetailResponseSchema,
  collectionListResponseSchema,
  collectionResponseSchema,
  documentDetailResponseSchema,
  documentPageResponseSchema,
  documentResponseSchema,
  ingestionResponseSchema,
  searchResponseSchema,
  statusResponseSchema,
  type CollectionDetailResponse,
  type CollectionResponse,
  type DocumentDetailResponse,
  type DocumentPageResponse,
  type DocumentResponse,
  type IngestionResponse,
  type SearchResponse,
  type StatusResponse,
} from './dto/knowledge-response.dto.js';
import { KnowledgeErrorsFilter } from './knowledge-errors.filter.js';
import {
  presentCollection,
  presentCollectionDetail,
  presentDocument,
  presentDocumentDetail,
  presentDocumentPage,
  presentIngestion,
  presentSearch,
} from './knowledge.presenter.js';
import { UploadErrorsFilter } from './upload-errors.filter.js';

const errorResponse = { standardSchema: errorResponseSchema };
const unavailable = {
  ...errorResponse,
  description: 'Pinecone fora do ar (vector_store_unavailable)',
};
const keyMissing = {
  ...errorResponse,
  description: 'Falta OPENAI_API_KEY (embedding_key_missing)',
};

/** O que o multer entrega com `memoryStorage` (sem depender de @types globais). */
interface UploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@ApiTags('knowledge')
@ApiBadRequestResponse({ ...errorResponse, description: 'Entrada inválida' })
@Controller('knowledge')
@UsePipes(InternalValidationPipe)
@UseFilters(KnowledgeErrorsFilter)
export class KnowledgeController {
  constructor(
    private readonly knowledge: KnowledgeService,
    @Inject(KNOWLEDGE_CONFIG) private readonly config: KnowledgeConfig,
  ) {}

  // ---------------------------------------------------------------- coleções

  @Get('collections')
  @ApiOperation({ summary: 'Lista as coleções da base de conhecimento' })
  @ApiOkResponse({ standardSchema: collectionListResponseSchema })
  async listCollections(): Promise<{ items: CollectionResponse[] }> {
    const items = await this.knowledge.listCollections();
    return { items: items.map(presentCollection) };
  }

  @Post('collections')
  @ApiOperation({ summary: 'Cria uma coleção' })
  @ApiCreatedResponse({ standardSchema: collectionResponseSchema })
  @ApiConflictResponse({ ...errorResponse, description: 'Nome já usado' })
  async createCollection(
    @Body({ schema: createCollectionSchema }) body: CreateCollectionDto,
  ): Promise<CollectionResponse> {
    return presentCollection(await this.knowledge.createCollection(body));
  }

  @Get('collections/:id')
  @ApiOperation({
    summary: 'Detalha uma coleção, com as versões de agentes que a usam',
  })
  @ApiOkResponse({ standardSchema: collectionDetailResponseSchema })
  @ApiNotFoundResponse(errorResponse)
  async getCollection(
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<CollectionDetailResponse> {
    return presentCollectionDetail(await this.knowledge.getCollection(id));
  }

  @Patch('collections/:id')
  @ApiOperation({ summary: 'Renomeia ou muda a descrição de uma coleção' })
  @ApiOkResponse({ standardSchema: collectionResponseSchema })
  @ApiNotFoundResponse(errorResponse)
  @ApiConflictResponse({ ...errorResponse, description: 'Nome já usado' })
  async updateCollection(
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: updateCollectionSchema }) body: UpdateCollectionDto,
  ): Promise<CollectionResponse> {
    return presentCollection(await this.knowledge.updateCollection(id, body));
  }

  @Delete('collections/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Exclui a coleção, seus documentos e o namespace no índice',
  })
  @ApiNoContentResponse({ description: 'Coleção excluída' })
  @ApiNotFoundResponse(errorResponse)
  async deleteCollection(
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<void> {
    await this.knowledge.deleteCollection(id);
  }

  // -------------------------------------------------------------- documentos

  @Get('collections/:id/documents')
  @ApiOperation({ summary: 'Lista os documentos de uma coleção' })
  @ApiOkResponse({ standardSchema: documentPageResponseSchema })
  @ApiNotFoundResponse(errorResponse)
  async listDocuments(
    @Param('id', { schema: idSchema }) id: string,
    @Query({ schema: documentListQuerySchema }) query: DocumentListQueryDto,
  ): Promise<DocumentPageResponse> {
    return presentDocumentPage(await this.knowledge.listDocuments(id, query));
  }

  @Post('collections/:id/documents/text')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Adiciona um texto colado (processado em fila)' })
  @ApiAcceptedResponse({ standardSchema: documentResponseSchema })
  @ApiNotFoundResponse(errorResponse)
  @ApiConflictResponse({ ...errorResponse, description: 'Conteúdo repetido' })
  @ApiUnprocessableEntityResponse(keyMissing)
  @ApiServiceUnavailableResponse(unavailable)
  async pasteText(
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: pasteTextSchema }) body: PasteTextDto,
  ): Promise<DocumentResponse> {
    if (body.content.length > this.config.maxTextChars) {
      throw new BadRequestException(
        badRequestBody([
          {
            path: 'content',
            message: `deve ter no máximo ${this.config.maxTextChars} caracteres`,
          },
        ]),
      );
    }
    return presentDocument(await this.knowledge.ingestText(id, body));
  }

  @Post('collections/:id/documents/files')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseFilters(UploadErrorsFilter)
  @UseInterceptors(FilesInterceptor('files'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['files'],
      properties: {
        files: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
          description:
            '.md, .markdown, .txt, .pdf, .docx ou .doc (limites em KNOWLEDGE_MAX_FILE_BYTES e KNOWLEDGE_MAX_FILES)',
        },
      },
    },
  })
  @ApiOperation({
    summary:
      'Envia arquivos (processados em fila); os inválidos voltam em rejected',
  })
  @ApiAcceptedResponse({ standardSchema: ingestionResponseSchema })
  @ApiNotFoundResponse(errorResponse)
  @ApiPayloadTooLargeResponse(errorResponse)
  @ApiUnprocessableEntityResponse(keyMissing)
  @ApiServiceUnavailableResponse(unavailable)
  async uploadFiles(
    @Param('id', { schema: idSchema }) id: string,
    @UploadedFiles() files: UploadedFile[] | undefined,
  ): Promise<IngestionResponse> {
    const result = await this.knowledge.ingestFiles(
      id,
      (files ?? []).map((file) => ({
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        buffer: file.buffer,
      })),
    );
    return presentIngestion(result);
  }

  @Get('documents/:id')
  @ApiOperation({ summary: 'Detalha um documento, com a prévia dos trechos' })
  @ApiOkResponse({ standardSchema: documentDetailResponseSchema })
  @ApiNotFoundResponse(errorResponse)
  async getDocument(
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<DocumentDetailResponse> {
    return presentDocumentDetail(await this.knowledge.getDocument(id));
  }

  @Delete('documents/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Exclui um documento e seus vetores' })
  @ApiNoContentResponse({ description: 'Documento excluído' })
  @ApiNotFoundResponse(errorResponse)
  @ApiConflictResponse({ ...errorResponse, description: 'Em processamento' })
  async deleteDocument(
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<void> {
    await this.knowledge.deleteDocument(id);
  }

  // ------------------------------------------------------------ busca/índice

  @Post('search')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Busca de teste nas coleções informadas' })
  @ApiOkResponse({ standardSchema: searchResponseSchema })
  @ApiUnprocessableEntityResponse(keyMissing)
  @ApiServiceUnavailableResponse(unavailable)
  async search(
    @Body({ schema: searchSchema }) body: SearchDto,
  ): Promise<SearchResponse> {
    return presentSearch(await this.knowledge.search(body));
  }

  @Get('status')
  @ApiOperation({
    summary: 'Situação do índice, da chave de embeddings e dos limites',
  })
  @ApiOkResponse({ standardSchema: statusResponseSchema })
  async status(): Promise<StatusResponse> {
    return {
      ...(await this.knowledge.status()),
      limits: this.knowledge.limits,
    };
  }

  @Post('reindex')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Reenvia ao índice os vetores guardados no Postgres',
  })
  @ApiAcceptedResponse({ description: 'Reindexação iniciada' })
  @ApiConflictResponse({ ...errorResponse, description: 'Já em andamento' })
  @ApiServiceUnavailableResponse(unavailable)
  async reindex(): Promise<{ started: true }> {
    await this.knowledge.reindex();
    return { started: true };
  }
}
