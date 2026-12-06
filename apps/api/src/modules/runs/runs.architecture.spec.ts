import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// RNF5: o domínio de execuções não depende da camada de interface nem da
// Mastra direto, e fala com agentes só pelo service (e tipos/erros).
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
    pattern: /from ['"][^'"]*agents\/agents\.repository/,
    reason: 'acessa o repository de agentes (use AgentsService)',
  },
  {
    pattern: /from ['"][^'"]*agents\/agent\.rules/,
    reason: 'usa as regras de agentes direto (use AgentsService)',
  },
  { pattern: /\b\w+(Exception)\b/, reason: 'usa exceções HTTP do Nest' },
];

describe('arquitetura do módulo runs', () => {
  const files = domainFiles(root);

  it('encontra os arquivos de domínio', () => {
    expect(files.map((f) => relative(root, f)).sort()).toEqual([
      'run-sweeper.ts',
      'run.clock.ts',
      'run.errors.ts',
      'run.executor.ts',
      'run.rules.ts',
      'run.scheduler.ts',
      'run.types.ts',
      'runs.config.ts',
      'runs.module.ts',
      'runs.repository.ts',
      'runs.service.ts',
    ]);
  });

  it.each(forbidden)('nenhum arquivo de domínio $reason', ({ pattern }) => {
    const offenders = files.filter((file) =>
      pattern.test(readFileSync(file, 'utf8')),
    );
    expect(offenders.map((f) => relative(root, f))).toEqual([]);
  });

  it('só src/shared/mastra importa @mastra/*', () => {
    const src = join(root, '..', '..');
    const all = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        return entry.isDirectory()
          ? all(path)
          : path.endsWith('.ts')
            ? [path]
            : [];
      });
    const offenders = all(src)
      .filter(
        (file) => !relative(src, file).startsWith(join('shared', 'mastra')),
      )
      .filter((file) => /from ['"]@mastra\//.test(readFileSync(file, 'utf8')));
    expect(offenders.map((f) => relative(src, f))).toEqual([]);
  });
});
