// E2E da memória dos agentes (spec 004, CA15) contra a API simulada.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { scheduledAgent } from '../src/test/fixtures/agents';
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

const memoryList = (page: Page) =>
  page.getByRole('list', { name: 'Memórias do agente' }).getByRole('listitem');

test('CA15: aba Memória lista e esquece com confirmação (teclado)', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { requests } = await mockApi(page);
  await page.goto(`/agents/${scheduledAgent.id}`);
  await page
    .getByRole('navigation', { name: 'Seções do agente' })
    .getByRole('link', { name: 'Memória' })
    .click();
  await expect(page).toHaveURL(`/agents/${scheduledAgent.id}/memory`);
  await expect(memoryList(page)).toHaveCount(2);

  const forget = page
    .getByRole('button', { name: /^Esquecer memória:/ })
    .first();
  await forget.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('alertdialog', {
    name: 'Esquecer esta memória?',
  });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(forget).toBeFocused();

  await forget.click();
  await dialog.getByRole('button', { name: 'Esquecer memória' }).click();
  await expect(page.getByText('Memória esquecida')).toBeVisible();
  await expect(memoryList(page)).toHaveCount(1);
  expect(
    requests.some(
      (request) =>
        request.method === 'DELETE' &&
        request.path.startsWith(`/agents/${scheduledAgent.id}/memories/`),
    ),
  ).toBe(true);
});

test('o formulário de edição tem o interruptor de memória e o envia no PATCH', async ({
  page,
}) => {
  const { requests } = await mockApi(page);
  await page.goto(`/agents/${scheduledAgent.id}/edit`);
  const toggle = page.getByRole('switch', { name: 'Memória ligada' });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page).toHaveURL(`/agents/${scheduledAgent.id}`);
  const patch = requests.find((request) => request.method === 'PATCH');
  expect(patch?.body).toEqual({ memory: { enabled: false } });
});

for (const theme of ['light', 'dark'] as const) {
  test(`axe: aba Memória e diálogo de esquecer (${theme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto(`/agents/${scheduledAgent.id}/memory`);
    await expect(memoryList(page)).toHaveCount(2);
    await page.waitForLoadState('networkidle');
    await expectNoSeriousViolations(page);

    await page
      .getByRole('button', { name: /^Esquecer memória:/ })
      .first()
      .click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await expectNoSeriousViolations(page);
  });
}
