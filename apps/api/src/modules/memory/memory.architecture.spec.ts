import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// RNF7: o domínio da memória não depende da camada de interface, da Mastra
// nem de outro módulo (só do `AgentsService` e do que está em `shared/`).
const root = import.meta.dirname;

function domainFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'interfaces' ? [] : domainFiles(path);
    }
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

const forbidden = [
  {
    pattern: /from ['"][^'"]*\/interfaces\//,
    reason: 'importa de interfaces/',
  },
  {
    pattern: /from ['"]@nestjs\/swagger['"]/,
    reason: 'importa @nestjs/swagger',
  },
  { pattern: /from ['"]zod['"]/, reason: 'importa Zod de DTO' },
  {
    pattern: /from ['"]@mastra\//,
    reason: 'importa @mastra/* direto (use src/shared/mastra/)',
  },
  {
    pattern: /from ['"][^'"]*\/runs\//,
    reason: 'depende do módulo runs (o runs é que depende da memória)',
  },
  {
    pattern: /from ['"][^'"]*agents\/agents\.repository/,
    reason: 'acessa o repository de agentes (use AgentsService)',
  },
  { pattern: /\b\w+(Exception)\b/, reason: 'usa exceções HTTP do Nest' },
];

describe('arquitetura do módulo memory', () => {
  const files = domainFiles(root);

  it('encontra os arquivos de domínio', () => {
    expect(files.map((f) => relative(root, f)).sort()).toEqual([
      'memory.config.ts',
      'memory.errors.ts',
      'memory.module.ts',
      'memory.repository.ts',
      'memory.rules.ts',
      'memory.service.ts',
      'memory.types.ts',
    ]);
  });

  it.each(forbidden)('nenhum arquivo de domínio $reason', ({ pattern }) => {
    const offenders = files.filter((file) =>
      pattern.test(readFileSync(file, 'utf8')),
    );
    expect(offenders.map((f) => relative(root, f))).toEqual([]);
  });
});
