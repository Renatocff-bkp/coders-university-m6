import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Os arquivos e2e compartilham o mesmo Postgres e fazem TRUNCATE.
    fileParallelism: false,
  },
});
