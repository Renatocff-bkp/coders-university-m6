// Primeiro import: o `.env` precisa estar carregado antes dos módulos.
import './load-env.js';

import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import { setupInternalDocs } from './internal-docs.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  setupInternalDocs(app);
  await app.listen(process.env.PORT ?? 8080);
}
await bootstrap();
