import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { scheduledAgent } from '../src/test/fixtures/agents';
import { mockApi } from './support/mock-api';

const SCREENS = [
  { name: 'lista', path: '/agents', ready: 'Agentes' },
  {
    name: 'detalhe',
    path: `/agents/${scheduledAgent.id}`,
    ready: scheduledAgent.name,
  },
  { name: 'novo', path: '/agents/new', ready: 'Novo agente' },
  {
    name: 'editar',
    path: `/agents/${scheduledAgent.id}/edit`,
    ready: 'Editar agente',
  },
] as const;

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

for (const theme of ['light', 'dark'] as const) {
  for (const screen of SCREENS) {
    test(`axe: ${screen.name} (${theme}) sem violações sérias (CA17)`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await mockApi(page);
      await page.goto(screen.path);
      await expect(
        page.getByRole('heading', { level: 1, name: screen.ready }),
      ).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoSeriousViolations(page);
    });
  }

  test(`axe: diálogo de arquivar (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto(`/agents/${scheduledAgent.id}`);
    await page.getByRole('button', { name: 'Mais ações' }).click();
    await page.getByRole('menuitem', { name: 'Arquivar agente' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await expectNoSeriousViolations(page);
  });
}

test('operável só com teclado, com foco visível (CA17)', async ({ page }) => {
  await mockApi(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/agents');
  await expect(
    page.getByRole('link', { name: scheduledAgent.name }),
  ).toBeVisible();

  // O skip link é o primeiro elemento focável e leva ao conteúdo.
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Ir para o conteúdo' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('#conteudo')).toBeFocused();

  // Tab até o agente e Enter abre o detalhe.
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(
      () => document.activeElement?.textContent ?? '',
    );
    if (focused.includes(scheduledAgent.name)) break;
  }
  await expect(
    page.getByRole('link', { name: scheduledAgent.name }),
  ).toBeFocused();
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const after = getComputedStyle(el, '::after');
    return getComputedStyle(el).boxShadow + after.boxShadow;
  });
  expect(ring).not.toBe('nonenone');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/agents/${scheduledAgent.id}$`));

  // Menu por teclado, diálogo abre e Esc fecha.
  const more = page.getByRole('button', { name: 'Mais ações' });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('menuitem', { name: 'Arquivar agente' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  // Formulário: Espaço liga a agenda; Shift+Tab volta.
  await page.goto(`/agents/${scheduledAgent.id}/edit`);
  const manual = page.getByRole('switch', { name: 'Permitir execução manual' });
  await manual.focus();
  await page.keyboard.press('Space');
  await expect(manual).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Shift+Tab');
  await expect(
    page.getByRole('switch', { name: 'Memória ligada' }),
  ).toBeFocused();
});
