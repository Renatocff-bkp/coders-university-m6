import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Os arquivos e2e compartilham o mesmo Postgres e fazem TRUNCATE.
    fileParallelism: false,
    // No Windows, o pool padrão (forks) às vezes perde o processo filho no
    // meio de um arquivo ("Worker exited unexpectedly", ~1 em 5 rodadas,
    // também antes da spec 004). Com threads a suíte fica estável.
    pool: 'threads',
    // Banco próprio (<nome>_test), criado e migrado antes; nunca o do dev.
    globalSetup: ['./test/global-setup.e2e.ts'],
    setupFiles: ['./test/setup.e2e.ts'],
  },
});
