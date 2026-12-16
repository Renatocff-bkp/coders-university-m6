import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { AgentsInternalHttpModule } from './modules/agents/interfaces/http/internal/agents-internal-http.module.js';
import { KnowledgeInternalHttpModule } from './modules/knowledge/interfaces/http/internal/knowledge-internal-http.module.js';
import { MemoryInternalHttpModule } from './modules/memory/interfaces/http/internal/memory-internal-http.module.js';
import { RunsInternalHttpModule } from './modules/runs/interfaces/http/internal/runs-internal-http.module.js';

export const INTERNAL_DOCS_PATH = 'internal/docs';

/**
 * Documentação OpenAPI apenas dos controllers internos, fora de produção.
 * Uma futura API pública terá documento próprio.
 */
export function setupInternalDocs(app: INestApplication): void {
  if (process.env.NODE_ENV === 'production') {
    return;
  }
  const config = new DocumentBuilder()
    .setTitle('API interna')
    .setDescription(
      'Gestão e execução dos agentes de IA (uso interno, sem autenticação).',
    )
    .setVersion('1')
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    include: [
      AgentsInternalHttpModule,
      RunsInternalHttpModule,
      MemoryInternalHttpModule,
      KnowledgeInternalHttpModule,
    ],
  });
  SwaggerModule.setup(INTERNAL_DOCS_PATH, app, document);
}
