import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// CA20 / RNF8: o domínio de agentes não depende da camada de interface.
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
    pattern: /\b\w+(Exception)\b/,
    reason: 'usa exceções HTTP do Nest',
  },
];

describe('arquitetura do módulo agents', () => {
  const files = domainFiles(root);

  it('encontra os arquivos de domínio', () => {
    expect(files.map((f) => relative(root, f)).sort()).toEqual([
      'agent.errors.ts',
      'agent.rules.ts',
      'agent.types.ts',
      'agents.module.ts',
      'agents.repository.ts',
      'agents.service.ts',
    ]);
  });

  it.each(forbidden)('nenhum arquivo de domínio $reason', ({ pattern }) => {
    const offenders = files.filter((file) =>
      pattern.test(readFileSync(file, 'utf8')),
    );
    expect(offenders.map((f) => relative(root, f))).toEqual([]);
  });
});
