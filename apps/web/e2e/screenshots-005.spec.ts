// Screenshots da revisão visual da spec 005 em .qa/005-rag-knowledge-base/.
// Fora do gate `test:e2e`: `bun run --filter=web screenshots`.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { test, type Page } from '@playwright/test';

import { HR_COLLECTION_ID } from '../src/test/fixtures/knowledge';
import { mockApi } from './support/mock-api';

const OUT = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '.qa',
  '005-rag-knowledge-base',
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
    test(`telas 005 ${theme} ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 700 ? 812 : 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      const { db } = await mockApi(page);

      await page.goto('/rag');
      await page.getByRole('link', { name: 'Políticas de RH' }).waitFor();
      await shot(page, `colecoes-${theme}-${width}`);

      await page.goto(`/rag/${HR_COLLECTION_ID}`);
      await page.getByText('Contrato escaneado').waitFor();
      await shot(page, `colecao-${theme}-${width}`);

      await page.getByLabel('Pergunta').fill('reembolso');
      await page.getByRole('button', { name: 'Buscar' }).click();
      await page.getByRole('list', { name: 'Resultados da busca' }).waitFor();
      await shot(page, `busca-${theme}-${width}`);

      db.knowledge.reset(false);
      db.knowledge.status.embedding.configured = false;
      await page.goto('/rag');
      await page.getByText('Nenhuma coleção ainda').waitFor();
      await shot(page, `vazio-sem-chave-${theme}-${width}`);
    });
  }
}
