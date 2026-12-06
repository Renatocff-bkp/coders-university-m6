import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

// E2E contra o build de produção (`vite preview`), com a API interceptada por
// `page.route` (e2e/support/mock-api.ts): roda sem Postgres nem API.
export default defineConfig({
  testDir: './e2e',
  testIgnore: ['**/screenshots*.spec.ts'],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `bun run build && bunx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
