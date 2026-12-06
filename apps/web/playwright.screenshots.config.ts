import { defineConfig } from '@playwright/test';

import base from './playwright.config';

// Gera as screenshots da revisão visual (003-CA16 e 002) em .qa/003-web-agents-app/ e .qa/002-agent-runs/.
// Fora do gate `test:e2e`: `bun run --filter=web screenshots`.
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: ['**/screenshots*.spec.ts'],
  fullyParallel: false,
  reporter: 'list',
});
