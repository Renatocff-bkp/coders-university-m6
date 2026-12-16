// E2E da base de conhecimento (spec 005) contra a API simulada, com axe.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { HR_COLLECTION_ID } from '../src/test/fixtures/knowledge';
import { mockApi } from './support/mock-api';

async function expectNoSeriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const serious = results.violations.filter(
    (violation) =>
      violation.impact === 'serious' || violation.impact === 'critical',
  );
  expect(
    serious.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      targets: violation.nodes.map((node) => node.target.join(' ')),
    })),
  ).toEqual([]);
}

test('CA2: o menu leva para /rag e o item fica ativo', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page);
  await page.goto('/agents');
  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Base de conhecimento' })
    .click();
  await expect(page).toHaveURL('/rag');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Base de conhecimento' }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Base de conhecimento' }),
  ).toHaveAttribute('data-active', 'true');
});

test('CA4/CA5: envia arquivos por upload e vê o processamento terminar', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { requests } = await mockApi(page);
  await page.goto(`/rag/${HR_COLLECTION_ID}`);
  await page.locator('input[type=file]').setInputFiles([
    {
      name: 'guia.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('# Guia\n\nTexto.'),
    },
    {
      name: 'Política.docx',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('PK\x03\x04 doc'),
    },
    {
      name: 'planilha.xlsx',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('x'),
    },
  ]);
  const selected = page.getByRole('list', { name: 'Arquivos selecionados' });
  await expect(selected.getByRole('listitem')).toHaveCount(3);
  await expect(selected.getByText(/Tipo não aceito/)).toBeVisible();
  await page.getByRole('button', { name: 'Remover planilha.xlsx' }).click();
  await page.getByRole('button', { name: 'Enviar 2 arquivos' }).click();
  await expect(
    page.getByText('2 arquivos na fila de processamento'),
  ).toBeVisible();

  const upload = requests.find((r) => r.path.endsWith('/documents/files'));
  expect(upload?.body).toEqual({
    files: [
      { name: 'guia.md', size: 14 },
      { name: 'Política.docx', size: 8 },
    ],
  });
  const row = page.getByRole('row').filter({ hasText: 'Política' }).first();
  await expect(row.getByText('Pronto')).toBeVisible({ timeout: 10_000 });
});

test('CA11: Pinecone fora do ar desabilita a ingestão', async ({ page }) => {
  const { db } = await mockApi(page);
  db.knowledge.status.vectorStore.reachable = false;
  await page.goto(`/rag/${HR_COLLECTION_ID}`);
  await expect(
    page.getByText('O Pinecone não está respondendo').first(),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Selecionar arquivos' }),
  ).toBeDisabled();
});

for (const theme of ['light', 'dark'] as const) {
  test(`axe: /rag (${theme}) sem violações sérias`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto('/rag');
    await expect(
      page.getByRole('link', { name: 'Políticas de RH' }),
    ).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectNoSeriousViolations(page);
  });

  test(`axe: coleção (${theme}) sem violações sérias`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto(`/rag/${HR_COLLECTION_ID}`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Políticas de RH' }),
    ).toBeVisible();
    await expect(page.getByText('Contrato escaneado')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectNoSeriousViolations(page);
  });

  test(`axe: diálogo de nova coleção (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto('/rag');
    await page.getByRole('button', { name: 'Nova coleção' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoSeriousViolations(page);
  });
}
