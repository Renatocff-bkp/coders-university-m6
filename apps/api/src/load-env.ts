import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Carrega o `.env` da raiz do monorepo antes de qualquer módulo ler
 * `process.env` (chaves dos provedores, Observe, banco). Variáveis que já estão
 * no ambiente têm precedência. Importado primeiro em `main.ts`; os testes não
 * passam por aqui, então nunca dependem do `.env`.
 */
const candidates = [
  resolve(process.cwd(), '.env'),
  resolve(import.meta.dirname, '../../../.env'),
];

const envFile = candidates.find((path) => existsSync(path));
if (envFile) {
  process.loadEnvFile(envFile);
}
