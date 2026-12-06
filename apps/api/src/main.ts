// Primeiro import: o `.env` precisa estar carregado antes dos módulos.
import './load-env.js';

import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import { setupInternalDocs } from './internal-docs.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  // SIGTERM/SIGINT disparam os hooks de desligamento: o executor marca como
  // interrompidas as Runs desta instância em vez de deixá-las órfãs.
  app.enableShutdownHooks();
  setupInternalDocs(app);
  await app.listen(process.env.PORT ?? 8080);
}
await bootstrap();
