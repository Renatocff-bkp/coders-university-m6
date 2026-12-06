import { defineConfig } from '@playwright/test';

import base from './playwright.config';

// Gera as screenshots da revisão visual (CA16) em .qa/003-web-agents-app/.
// Fora do gate `test:e2e`: `bun run --filter=web screenshots`.
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: ['**/screenshots.spec.ts'],
  fullyParallel: false,
  reporter: 'list',
});
