import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// RNF3 (spec 005): o domínio da base de conhecimento não depende da camada de
// interface, dos SDKs (Mastra, Pinecone) nem dos módulos agents/runs.
const root = import.meta.dirname;
const src = join(root, '..', '..');

function tsFiles(dir: string, skipInterfaces = true): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return skipInterfaces && entry.name === 'interfaces'
        ? []
        : tsFiles(path, skipInterfaces);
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
    pattern: /from ['"]@pinecone-database\//,
    reason: 'importa o SDK do Pinecone',
  },
  {
    pattern: /from ['"](@redis\/|redis['"])/,
    reason: 'importa o cliente Redis (use a porta CACHE)',
  },
  {
    pattern: /from ['"][^'"]*\/shared\/cache\/(?!cache-port|cache-key)/,
    reason: 'importa a implementação do cache (use a porta CACHE)',
  },
  {
    pattern: /from ['"][^'"]*\/(runs|agents|memory)\//,
    reason: 'depende de agents, runs ou memory (eles dependem deste módulo)',
  },
  { pattern: /\b\w+(Exception)\b/, reason: 'usa exceções HTTP do Nest' },
];

describe('arquitetura do módulo knowledge', () => {
  const files = tsFiles(root);

  it('encontra os arquivos de domínio', () => {
    expect(
      files.map((f) => relative(root, f).replace(/\\/g, '/')).sort(),
    ).toEqual([
      'chunker.ts',
      'extractors/extract-text.ts',
      'file-signature.ts',
      'index.reconciler.ts',
      'ingestion.executor.ts',
      'ingestion.pipeline.ts',
      'ingestion.sweeper.ts',
      'knowledge.config.ts',
      'knowledge.errors.ts',
      'knowledge.module.ts',
      'knowledge.repository.ts',
      'knowledge.rules.ts',
      'knowledge.service.ts',
      'knowledge.types.ts',
    ]);
  });

  it.each(forbidden)('nenhum arquivo de domínio $reason', ({ pattern }) => {
    const offenders = files.filter((file) =>
      pattern.test(readFileSync(file, 'utf8')),
    );
    expect(offenders.map((f) => relative(root, f))).toEqual([]);
  });

  it('só shared/mastra importa @mastra/* e só shared/vector-store fala com o Pinecone', () => {
    const offenders = tsFiles(src, false).filter((file) => {
      const path = relative(src, file).replace(/\\/g, '/');
      const text = readFileSync(file, 'utf8');
      return (
        (/from ['"]@mastra\//.test(text) &&
          !path.startsWith('shared/mastra/')) ||
        (/X-Pinecone-API-Version/.test(text) &&
          !path.startsWith('shared/vector-store/'))
      );
    });
    expect(offenders.map((f) => relative(src, f))).toEqual([]);
  });

  it('só shared/cache/redis-client.ts importa o cliente Redis (spec 006, RNF3)', () => {
    const offenders = tsFiles(src, false).filter((file) => {
      const path = relative(src, file).replace(/\\/g, '/');
      return (
        /from ['"](@redis\/|redis['"])/.test(readFileSync(file, 'utf8')) &&
        path !== 'shared/cache/redis-client.ts'
      );
    });
    expect(offenders.map((f) => relative(src, f))).toEqual([]);
  });
});
