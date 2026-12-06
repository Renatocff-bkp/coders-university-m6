import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { test, type Page } from '@playwright/test';

import {
  manyAgents,
  scheduledAgent,
  defaultAgents,
} from '../src/test/fixtures/agents';
import { mockApi } from './support/mock-api';

const OUT = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '.qa',
  '003-web-agents-app',
);
const WIDTHS = [375, 768, 1280] as const;
const THEMES = ['light', 'dark'] as const;

mkdirSync(OUT, { recursive: true });

async function setup(
  page: Page,
  theme: (typeof THEMES)[number],
  width: number,
) {
  await page.setViewportSize({ width, height: width < 700 ? 812 : 900 });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  await mockApi(page, [...defaultAgents, ...manyAgents(18)]);
}

async function shot(page: Page, name: string) {
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
}

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`telas ${theme} ${width}px`, async ({ page }) => {
      await setup(page, theme, width);

      await page.goto('/agents');
      await page.getByRole('heading', { name: 'Agentes', level: 1 }).waitFor();
      await shot(page, `lista-${theme}-${width}`);

      await page.goto(`/agents/${scheduledAgent.id}`);
      await page.getByText('Próximas execuções previstas').waitFor();
      await shot(page, `detalhe-${theme}-${width}`);

      await page.goto(`/agents/${scheduledAgent.id}/edit`);
      await page.getByLabel('Expressão da agenda (cron)').waitFor();
      await page.getByText('Próximas execuções previstas').waitFor();
      await shot(page, `formulario-${theme}-${width}`);

      await page.goto(`/agents/${scheduledAgent.id}`);
      await page.getByRole('button', { name: 'Mais ações' }).click();
      await page.getByRole('menuitem', { name: 'Arquivar agente' }).click();
      await page.getByRole('alertdialog').waitFor();
      await page.screenshot({
        path: join(OUT, `dialogo-${theme}-${width}.png`),
      });
    });
  }
}
