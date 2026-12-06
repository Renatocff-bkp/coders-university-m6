import { Injectable } from '@nestjs/common';

import type { Provider } from './models.js';

/** Variável de ambiente que o model router da Mastra lê para cada provedor. */
export const PROVIDER_KEY_ENV: Record<Provider, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
};

/**
 * Diz se a chave de um provedor está configurada, sem nunca expor o valor.
 * Lê o ambiente a cada chamada: trocar a chave no processo vale na hora.
 */
@Injectable()
export class ProviderKeys {
  has(provider: Provider): boolean {
    const value = process.env[PROVIDER_KEY_ENV[provider]];
    return typeof value === 'string' && value.trim().length > 0;
  }
}
