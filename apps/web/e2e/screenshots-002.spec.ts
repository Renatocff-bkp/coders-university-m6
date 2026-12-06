// Screenshots da revisão visual da spec 002 em .qa/002-agent-runs/.
// Fora do gate `test:e2e`: `bun run --filter=web screenshots`.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { test, type Page } from '@playwright/test';

import { fixtureId, scheduledAgent } from '../src/test/fixtures/agents';
import { mockApi } from './support/mock-api';

const OUT = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '.qa',
  '002-agent-runs',
);
const WIDTHS = [375, 1280] as const;
const THEMES = ['light', 'dark'] as const;

mkdirSync(OUT, { recursive: true });

async function shot(page: Page, name: string) {
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
}

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`telas 002 ${theme} ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 700 ? 812 : 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await mockApi(page);

      await page.goto(`/agents/${scheduledAgent.id}/runs`);
      await page.getByText('2 execuções').waitFor();
      await shot(page, `execucoes-${theme}-${width}`);

      await page.goto(`/agents/${scheduledAgent.id}/versions`);
      await page.getByRole('link', { name: /Versão 3/ }).waitFor();
      await shot(page, `versoes-${theme}-${width}`);

      await page.goto(`/agents/${scheduledAgent.id}/versions/1`);
      await page.getByText('Versão anterior — a atual é a 3').waitFor();
      await shot(page, `versao-${theme}-${width}`);

      await page.goto(`/runs/${fixtureId(20_001)}`);
      await page.getByRole('region', { name: 'Saída' }).waitFor();
      await shot(page, `execucao-${theme}-${width}`);

      await page.goto(`/runs/${fixtureId(20_002)}`);
      await page.getByText('A execução falhou').waitFor();
      await shot(page, `execucao-falha-${theme}-${width}`);

      await page.goto(`/agents/${scheduledAgent.id}`);
      await page.getByRole('button', { name: 'Executar' }).click();
      await page.getByRole('dialog').waitFor();
      await page.screenshot({
        path: join(OUT, `dialogo-executar-${theme}-${width}.png`),
      });
    });
  }
}
