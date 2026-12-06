// Chaves falsas dos provedores para os e2e. Nenhum teste chama um provedor
// real (RNF2); o valor só serve para `ProviderKeys.has()` responder `true`.
import { PROVIDER_KEY_ENV } from '../src/shared/mastra/provider-keys.js';

const saved = Object.fromEntries(
  Object.values(PROVIDER_KEY_ENV).map((name) => [name, process.env[name]]),
);

/** Define quais provedores "têm chave". Padrão: só a Anthropic. */
export function useProviderKeys(
  keys: Partial<Record<keyof typeof PROVIDER_KEY_ENV, boolean>> = {
    anthropic: true,
  },
): void {
  for (const [provider, name] of Object.entries(PROVIDER_KEY_ENV)) {
    if (keys[provider as keyof typeof PROVIDER_KEY_ENV]) {
      process.env[name] = 'e2e-fake-key';
    } else {
      delete process.env[name];
    }
  }
}

export function restoreProviderKeys(): void {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}
