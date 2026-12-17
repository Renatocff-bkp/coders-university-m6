// E2E das execuções e versões (spec 002, CA21–CA28) contra a API simulada.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import {
  archivedAgent,
  fixtureId,
  legacyModelAgent,
  manualAgent,
  pausedScheduleAgent,
  scheduledAgent,
} from '../src/test/fixtures/agents';
import { AUTH_ERROR, makeApprovalRun } from '../src/test/fixtures/runs';
import { mockApi } from './support/mock-api';

const failedRunId = fixtureId(20_002);
const cronRunId = fixtureId(20_001);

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

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('CA21: executar pelo diálogo leva à execução, que conclui sem recarregar', async ({
  page,
}) => {
  const api = await mockApi(page);
  await page.goto(`/agents/${scheduledAgent.id}`);
  await page.getByRole('button', { name: 'Executar' }).click();
  const dialog = page.getByRole('dialog', {
    name: `Executar ${scheduledAgent.name}`,
  });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Entrada (opcional)').fill('Resuma só o PR 42');
  await dialog.getByRole('button', { name: 'Executar' }).click();

  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}$/);
  const status = page.getByText(/^Status da execução: /);
  await expect(status).toHaveText(/Na fila|Executando/);
  await expect(status).toHaveText('Status da execução: Concluída', {
    timeout: 10_000,
  });
  await expect(status).toHaveAttribute('aria-live', 'polite');
  const output = page.getByRole('region', { name: 'Saída' });
  await expect(output).toContainText('Resumo dos pull requests abertos');
  const rail = page.getByRole('complementary', {
    name: 'Detalhes da execução',
  });
  await expect(rail).toContainText('1.550');
  await expect(rail).toContainText('US$ 0,0059');
  expect(
    api.requests.find((r) => r.method === 'POST' && r.path.endsWith('/runs'))
      ?.body,
  ).toEqual({ input: 'Resuma só o PR 42' });
});

for (const [agent, message] of [
  [archivedAgent, 'Agentes arquivados não podem ser executados.'],
  [pausedScheduleAgent, 'A execução manual está desligada. Ligue-a em Editar.'],
  [
    legacyModelAgent,
    'O modelo deste agente não está mais disponível. Escolha outro em Editar.',
  ],
] as const) {
  test(`CA22: "Executar" desabilitado com motivo (${agent.name})`, async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto(`/agents/${agent.id}`);
    const button = page.getByRole('button', { name: 'Executar' });
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(button).toHaveAccessibleDescription(message);
    await button.focus();
    await expect(page.getByRole('tooltip')).toContainText(message);
  });
}

test('CA22/CA23: 422 no diálogo mantém o texto e desabilita o botão', async ({
  page,
}) => {
  const api = await mockApi(page);
  await page.goto(`/agents/${manualAgent.id}`);
  await page.getByRole('button', { name: 'Executar' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Entrada (opcional)').fill('Não pode sumir');
  api.db.providerKeys.openai = false;
  await page.keyboard.press('Control+Enter');

  await expect(
    dialog.getByRole('alert').or(dialog.locator('[data-slot=alert]')),
  ).toContainText('A chave do provedor OpenAI não está configurada na API.');
  await expect(dialog.getByLabel('Entrada (opcional)')).toHaveValue(
    'Não pode sumir',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Executar' }),
  ).toHaveAccessibleDescription(
    'A chave do provedor OpenAI não está configurada na API.',
  );
});

test('CA24: execução que falhou mostra o Alert, sem saída', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(`/runs/${failedRunId}`);
  await expect(page.getByText('A execução falhou')).toBeVisible();
  await expect(page.getByText(AUTH_ERROR)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Saída' })).toHaveCount(0);
});

test('CA25: aba Execuções lista, abre a execução e mostra o vazio', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(`/agents/${scheduledAgent.id}`);
  await page
    .getByRole('navigation', { name: 'Seções do agente' })
    .getByRole('link', { name: 'Execuções' })
    .click();
  await expect(page).toHaveURL(`/agents/${scheduledAgent.id}/runs`);
  await expect(page.getByText('2 execuções')).toBeVisible();
  await expect(page.getByText(AUTH_ERROR)).toBeVisible();
  await page
    .getByRole('link', { name: /, execução de / })
    .first()
    .click();
  await expect(page).toHaveURL(`/runs/${cronRunId}`);
  await expect(page.getByText(/^Agendado para /)).toBeVisible();

  await page.goto(`/agents/${manualAgent.id}/runs`);
  await expect(
    page.getByRole('heading', { name: 'Nenhuma execução ainda' }),
  ).toBeVisible();
});

test('CA26: aba Versões e versão antiga com aviso', async ({ page }) => {
  await mockApi(page);
  await page.goto(`/agents/${scheduledAgent.id}/versions`);
  const current = page.getByRole('link', { name: /Versão 3/ });
  await expect(current).toContainText('Atual');
  await page.getByRole('link', { name: /Versão 1/ }).click();
  await expect(page).toHaveURL(`/agents/${scheduledAgent.id}/versions/1`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Versão 1' }),
  ).toBeVisible();
  await expect(page.getByText('Versão anterior — a atual é a 3')).toBeVisible();
});

test('CA27: salvar instruções novas avisa a versão e atualiza o trilho', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(`/agents/${scheduledAgent.id}/edit`);
  await page
    .getByLabel('Instruções', { exact: true })
    .fill('Instruções da versão 4.');
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(
    page.getByText('Alterações salvas — versão 4 criada'),
  ).toBeVisible();
  await expect(page).toHaveURL(`/agents/${scheduledAgent.id}`);
  await expect(
    page
      .getByRole('complementary', { name: 'Configuração' })
      .getByRole('link', { name: 'Versão 4' }),
  ).toBeVisible();
});

const NEW_SCREENS = [
  {
    name: 'execuções',
    path: `/agents/${scheduledAgent.id}/runs`,
    ready: () => 'Execuções',
  },
  {
    name: 'versões',
    path: `/agents/${scheduledAgent.id}/versions`,
    ready: () => 'Versões',
  },
  {
    name: 'versão',
    path: `/agents/${scheduledAgent.id}/versions/1`,
    ready: () => 'Versão 1',
  },
  { name: 'execução', path: `/runs/${cronRunId}`, ready: () => /Execução/ },
  {
    name: 'execução com falha',
    path: `/runs/${failedRunId}`,
    ready: () => /Execução/,
  },
] as const;

for (const theme of ['light', 'dark'] as const) {
  for (const screen of NEW_SCREENS) {
    test(`CA28: axe ${screen.name} (${theme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await mockApi(page);
      await page.goto(screen.path);
      await expect(
        page.getByRole('heading', { name: screen.ready() }).first(),
      ).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoSeriousViolations(page);
    });
  }

  test(`CA28: axe diálogo Executar (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto(`/agents/${scheduledAgent.id}`);
    await page.getByRole('button', { name: 'Executar' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoSeriousViolations(page);
  });
}

test('CA28: abas e diálogo só com teclado (foco preso e Esc)', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(`/agents/${scheduledAgent.id}`);
  const tabs = page.getByRole('navigation', { name: 'Seções do agente' });
  await tabs.getByRole('link', { name: 'Versões' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`/agents/${scheduledAgent.id}/versions`);
  await expect(tabs.getByRole('link', { name: 'Versões' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  const run = page.getByRole('button', { name: 'Executar' });
  await run.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Entrada (opcional)')).toBeFocused();
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press('Tab');
    expect(
      await dialog.evaluate((el) => el.contains(document.activeElement)),
    ).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(run).toBeFocused();
});

test('CA28: telas novas não rolam na horizontal em 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockApi(page);
  for (const screen of NEW_SCREENS) {
    await page.goto(screen.path);
    await expect(
      page.getByRole('heading', { name: screen.ready() }).first(),
    ).toBeVisible();
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, screen.name).toBeLessThanOrEqual(0);
  }
});

test.describe('aprovação do plano (spec 007)', () => {
  const approvalId = fixtureId(40_201);

  test('toggle em Ferramentas, revisão do plano e aprovação', async ({
    page,
  }) => {
    const api = await mockApi(page);
    api.db.runs.unshift(makeApprovalRun(scheduledAgent, { id: approvalId }));

    // O toggle fica na seção Ferramentas e vai no PATCH.
    await page.goto(`/agents/${scheduledAgent.id}/edit`);
    const toggle = page.getByRole('switch', { name: 'Exige aprovação' });
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect
      .poll(
        () =>
          api.requests.find(
            (request) =>
              request.method === 'PATCH' &&
              request.path === `/agents/${scheduledAgent.id}`,
          )?.body,
      )
      .toMatchObject({ requiresApproval: true });

    await page.goto(`/runs/${approvalId}`);
    const panel = page.getByRole('region', { name: 'Revisar plano' });
    await expect(panel).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectNoSeriousViolations(page);

    await panel.getByRole('button', { name: 'Aprovar e executar' }).click();
    await expect(page.getByText('Status da execução: Concluída')).toBeVisible({
      timeout: 10_000,
    });
    await expect(panel).toBeHidden();
  });
});
