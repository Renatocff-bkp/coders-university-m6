import { expect, test } from '@playwright/test';

import {
  archivedAgent,
  defaultAgents,
  fixtureId,
  legacyModelAgent,
  longInstructionsAgent,
  manualAgent,
  manyAgents,
  scheduledAgent,
} from '../src/test/fixtures/agents';
import { mockApi } from './support/mock-api';

test.describe('lista', () => {
  test('pagina, filtra e mantém o estado na URL (CA2)', async ({ page }) => {
    await mockApi(page, [...manyAgents(25), ...manyAgents(3, 'archived')]);
    await page.goto('/agents');
    const rows = page.getByRole('table').getByRole('row');
    await expect(rows).toHaveCount(1 + 20);
    await expect(page.getByText('25 agentes ativos')).toBeVisible();

    await page.getByRole('link', { name: 'Página 2' }).click();
    await expect(page).toHaveURL(/\/agents\?page=2$/);
    await expect(rows).toHaveCount(1 + 5);
    await page.reload();
    await expect(rows).toHaveCount(1 + 5);

    await page.getByRole('link', { name: 'Arquivados' }).click();
    await expect(page).toHaveURL(/\?status=archived$/);
    await expect(rows).toHaveCount(1 + 3);

    await page.getByRole('link', { name: 'Todos' }).click();
    await expect(page.getByText('28 agentes', { exact: true })).toBeVisible();
  });

  test('estado vazio e erro com "Tentar de novo" (CA3)', async ({ page }) => {
    const api = await mockApi(page, []);
    await page.goto('/agents');
    await expect(page.getByText('Nenhum agente ainda')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Criar agente' }),
    ).toBeVisible();

    api.setOffline(true);
    await page.reload();
    await expect(
      page.getByText('Não foi possível carregar os agentes.'),
    ).toBeVisible({ timeout: 15_000 });
    api.setOffline(false);
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.getByText('Nenhum agente ainda')).toBeVisible();
  });

  test('linha abre o detalhe; Ctrl+clique abre nova aba (CA4)', async ({
    page,
    context,
  }) => {
    await mockApi(page);
    await page.goto('/agents');
    const link = page.getByRole('link', { name: scheduledAgent.name });
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      link.click({ modifiers: ['ControlOrMeta'] }),
    ]);
    await expect(popup).toHaveURL(new RegExp(`/agents/${scheduledAgent.id}$`));
    await popup.close();

    // Clicar em qualquer ponto da linha (fora do nome) também abre o detalhe.
    const cell = page
      .getByRole('row', { name: new RegExp(scheduledAgent.name) })
      .getByText('Agendado');
    const box = await cell.boundingBox();
    if (!box) throw new Error('célula sem posição');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page).toHaveURL(new RegExp(`/agents/${scheduledAgent.id}$`));
  });

  test('URL inválida é corrigida sem entrada no histórico (CA25)', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto('/agents/new');
    await page.goto('/agents?status=foo&page=abc');
    await expect(page).toHaveURL(/\/agents$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/agents\/new$/);
  });
});

test.describe('detalhe', () => {
  test('agenda legível no fuso do agente (CA5)', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-05T12:00:00.000Z'));
    await mockApi(page);
    await page.goto(`/agents/${scheduledAgent.id}`);
    const rail = page.getByRole('complementary', { name: 'Configuração' });
    await expect(
      rail.getByText('Às 09:00, de segunda-feira a sexta-feira'),
    ).toBeVisible();
    await expect(rail.getByText(/Brasília/)).toBeVisible();
    const runs = rail.getByRole('listitem');
    await expect(runs).toHaveCount(3);
    await expect(runs.nth(0)).toHaveText(/7 de dez\.?, 09:00/);
    await expect(runs.nth(1)).toHaveText(/8 de dez\.?, 09:00/);
    await expect(runs.nth(2)).toHaveText(/9 de dez\.?, 09:00/);

    await page.goto(`/agents/${manualAgent.id}`);
    await expect(page.getByText('Sem agenda')).toBeVisible();
  });

  test('instruções longas sem rolagem horizontal e com largura de leitura (CA6)', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto(`/agents/${longInstructionsAgent.id}`);
    await expect(
      page.getByRole('heading', { name: 'Instruções', exact: true }),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const doc = page
      .locator('section', {
        has: page.getByRole('heading', { name: 'Instruções', exact: true }),
      })
      .locator('div.font-serif');
    const { width, fontSize } = await doc.evaluate((el) => ({
      width: el.getBoundingClientRect().width,
      fontSize: parseFloat(getComputedStyle(el).fontSize),
    }));
    // ~68 caracteres por linha: largura ≤ 68ch (1ch ≈ 0,5em na Source Serif 4).
    expect(width / fontSize).toBeLessThanOrEqual(68 * 0.6);
  });

  test('não encontrado, arquivado sem formulário e rota desconhecida (CA14)', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto(`/agents/${fixtureId(424242)}`);
    await expect(
      page.getByRole('heading', { name: 'Agente não encontrado' }),
    ).toBeVisible();

    await page.goto(`/agents/${archivedAgent.id}/edit`);
    await expect(
      page.getByText('Este agente está arquivado e não pode ser editado'),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Salvar alterações' }),
    ).toHaveCount(0);

    await page.goto('/qualquer/coisa');
    await expect(
      page.getByRole('heading', { name: 'Página não encontrada' }),
    ).toBeVisible();
    await expect(page).toHaveTitle('Página não encontrada — Agentes');
  });

  test('arquivar com confirmação (CA13)', async ({ page }) => {
    await mockApi(page);
    await page.goto(`/agents/${scheduledAgent.id}`);
    await page.getByRole('button', { name: 'Mais ações' }).click();
    await page.getByRole('menuitem', { name: 'Arquivar agente' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText(`Arquivar “${scheduledAgent.name}”?`);
    await dialog.getByRole('button', { name: 'Arquivar agente' }).click();

    await expect(
      page.getByText('Agente arquivado', { exact: true }),
    ).toBeVisible();
    await expect(
      page.locator('[data-slot=badge]', { hasText: 'Arquivado' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Editar' })).toHaveCount(0);

    await page.getByRole('link', { name: 'Agentes' }).first().click();
    await expect(
      page.getByRole('link', { name: manualAgent.name }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: scheduledAgent.name }),
    ).toHaveCount(0);
  });
});

test.describe('formulário', () => {
  test('cria um agente e ele aparece na lista (CA7)', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agents/new');
    await page.getByLabel('Nome').fill('Resumo diário');
    await page.getByLabel('Instruções', { exact: true }).fill('Resuma o dia.');
    await page.getByRole('combobox', { name: 'Modelo' }).click();
    await page.getByRole('option', { name: 'GPT-5.6 Luna' }).click();
    await page.getByRole('button', { name: 'Criar agente' }).click();

    await expect(page.getByText('Agente criado')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Resumo diário' }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Agentes' }).first().click();
    await expect(
      page.getByRole('link', { name: 'Resumo diário' }),
    ).toBeVisible();
  });

  test('erros inline e foco no nome (CA8)', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agents/new');
    await page.getByRole('switch', { name: 'Executar em uma agenda' }).click();
    await page.getByRole('button', { name: 'Criar agente' }).click();
    await expect(page.getByText('Informe o nome do agente.')).toBeVisible();
    await expect(
      page.getByText('Escreva as instruções do agente.'),
    ).toBeVisible();
    await expect(
      page.getByText('Informe a expressão da agenda.'),
    ).toBeVisible();
    await expect(page.getByLabel('Nome')).toBeFocused();
  });

  test('cron inválido imediato, atalho e fuso pelo combobox (CA9)', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto('/agents/new');
    await page.getByRole('switch', { name: 'Executar em uma agenda' }).click();
    const expression = page.getByLabel('Expressão da agenda (cron)');
    await expression.fill('61 * * * *');
    await expect(page.getByText('Expressão cron inválida.')).toBeVisible();

    await page.getByRole('button', { name: 'Dias úteis às 9h' }).click();
    await expect(expression).toHaveValue('0 9 * * 1-5');
    await expect(
      page.getByText('Às 09:00, de segunda-feira a sexta-feira'),
    ).toBeVisible();

    await page.getByRole('combobox', { name: 'Fuso horário' }).click();
    await page.getByPlaceholder('Buscar fuso, ex.: São Paulo…').fill('Tokyo');
    await page.getByRole('option', { name: /Asia\/Tokyo/ }).click();
    await expect(
      page.getByRole('combobox', { name: 'Fuso horário' }),
    ).toContainText('Asia/Tokyo');
  });

  test('nome duplicado vira erro inline (CA10)', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agents/new');
    await page.getByLabel('Nome').fill(scheduledAgent.name.toUpperCase());
    await page.getByLabel('Instruções', { exact: true }).fill('Algo.');
    await page.getByRole('button', { name: 'Criar agente' }).click();
    await expect(
      page.getByText(
        'Já existe um agente ativo com este nome. Escolha outro nome.',
      ),
    ).toBeVisible();
    await expect(page.getByLabel('Instruções', { exact: true })).toHaveValue(
      'Algo.',
    );
  });

  test('PATCH só com as instruções alteradas (CA11)', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto(`/agents/${scheduledAgent.id}/edit`);
    await page
      .getByLabel('Instruções', { exact: true })
      .fill('Instruções revisadas.');
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.getByText('Alterações salvas')).toBeVisible();
    const patch = api.requests.find((request) => request.method === 'PATCH');
    expect(patch?.body).toEqual({ instructions: 'Instruções revisadas.' });
  });

  test('sair com alterações pede confirmação (CA12)', async ({ page }) => {
    await mockApi(page);
    await page.goto(`/agents/${scheduledAgent.id}/edit`);
    await page.getByLabel('Nome').fill('Outro nome');
    await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Agentes' })
      .click();
    const dialog = page.getByRole('alertdialog', {
      name: 'Descartar alterações?',
    });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Continuar editando' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/agents/${scheduledAgent.id}/edit$`),
    );
    await expect(page.getByLabel('Nome')).toHaveValue('Outro nome');

    await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Agentes' })
      .click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Descartar alterações' })
      .click();
    await expect(page).toHaveURL(/\/agents$/);
  });

  test('modelo fora da lista bloqueia o PATCH (CA21)', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto(`/agents/${legacyModelAgent.id}/edit`);
    await expect(page.getByText('Escolha um modelo disponível.')).toBeVisible();
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    expect(api.requests.some((request) => request.method === 'PATCH')).toBe(
      false,
    );

    await page.getByRole('combobox', { name: 'Modelo' }).click();
    await page.getByRole('option', { name: 'Claude Haiku 5.5' }).click();
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.getByText('Alterações salvas')).toBeVisible();
    expect(
      api.requests.find((request) => request.method === 'PATCH')?.body,
    ).toEqual({
      model: 'anthropic/claude-haiku-5-5',
    });
  });

  test('400 com issues por campo e no topo (CA22)', async ({ page }) => {
    const api = await mockApi(page);
    api.override((request) =>
      request.method() === 'POST'
        ? {
            status: 400,
            body: {
              statusCode: 400,
              error: 'Bad Request',
              message: ['expressão cron inválida', 'corpo inválido'],
              issues: [
                {
                  path: 'triggers.cron.expression',
                  message: 'expressão cron inválida',
                },
                { path: '', message: 'corpo inválido' },
              ],
            },
          }
        : undefined,
    );
    await page.goto('/agents/new');
    await page.getByLabel('Nome').fill('Com agenda');
    await page.getByLabel('Instruções', { exact: true }).fill('Algo.');
    await page.getByRole('switch', { name: 'Executar em uma agenda' }).click();
    await page.getByLabel('Expressão da agenda (cron)').fill('0 9 * * *');
    await page.getByRole('button', { name: 'Criar agente' }).click();
    await expect(
      page.getByText('Expressão cron inválida', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Corpo inválido' }),
    ).toBeVisible();
  });

  test('409 do PATCH: arquivado vai ao detalhe; ativo é nome duplicado (CA23)', async ({
    page,
  }) => {
    const api = await mockApi(page);
    let archiveOnPatch = true;
    api.override((request) => {
      if (request.method() !== 'PATCH') return undefined;
      if (archiveOnPatch) {
        const agent = api.db.find(manualAgent.id);
        if (agent) agent.status = 'archived';
      }
      return {
        status: 409,
        body: { statusCode: 409, error: 'Conflict', message: 'Conflito' },
      };
    });
    await page.goto(`/agents/${manualAgent.id}/edit`);
    await page.getByLabel('Nome').fill('Novo nome');
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page).toHaveURL(new RegExp(`/agents/${manualAgent.id}$`));
    await expect(
      page.getByText('Este agente está arquivado e não pode ser editado'),
    ).toBeVisible();

    archiveOnPatch = false;
    await page.goto(`/agents/${scheduledAgent.id}/edit`);
    await page.getByLabel('Nome').fill('Novo nome');
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(
      page.getByText(
        'Já existe um agente ativo com este nome. Escolha outro nome.',
      ),
    ).toBeVisible();
  });

  test('desligar e religar a agenda (CA24)', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto(`/agents/${scheduledAgent.id}/edit`);
    await page.getByRole('switch', { name: 'Executar em uma agenda' }).click();
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.getByText('Alterações salvas')).toBeVisible();
    expect(
      api.requests.find((request) => request.method === 'PATCH')?.body,
    ).toEqual({
      triggers: { cron: { enabled: false } },
    });

    await page.getByRole('link', { name: 'Editar' }).click();
    await page.getByRole('switch', { name: 'Executar em uma agenda' }).click();
    await expect(page.getByLabel('Expressão da agenda (cron)')).toHaveValue(
      '0 9 * * 1-5',
    );
    await expect(
      page.getByRole('combobox', { name: 'Fuso horário' }),
    ).toContainText('America/Sao_Paulo');
  });
});

test.describe('aplicação', () => {
  test('títulos de aba por tela (CA26)', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agents');
    await expect(page).toHaveTitle('Agentes');
    await page.goto('/agents/new');
    await expect(page).toHaveTitle('Novo agente — Agentes');
    await page.goto(`/agents/${scheduledAgent.id}`);
    await expect(page).toHaveTitle(`${scheduledAgent.name} — Agentes`);
    await page.goto(`/agents/${scheduledAgent.id}/edit`);
    await expect(page).toHaveTitle(`Editar ${scheduledAgent.name} — Agentes`);
    await page.goto('/');
    await expect(page).toHaveURL(/\/agents$/);
  });

  test('tema segue o sistema, persiste e não pisca (CA15)', async ({
    page,
  }) => {
    await mockApi(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/agents');
    await expect(page.locator('html')).toHaveClass(/dark/);

    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    await page.getByRole('button', { name: /^Tema:/ }).click();
    await page.getByRole('menuitemradio', { name: 'Escuro' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    // Antes de qualquer script do bundle, o script inline já aplicou o tema.
    await page.route('**/assets/*.js', (route) => route.abort());
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#121826',
    );
  });

  test('sem transições de movimento com prefers-reduced-motion (CA18)', async ({
    page,
  }) => {
    await mockApi(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/agents/${scheduledAgent.id}`);
    await page.getByRole('button', { name: 'Mais ações' }).click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const durations = await menu.evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.animationDuration, style.transitionDuration];
    });
    for (const duration of durations) {
      expect(parseFloat(duration)).toBeLessThanOrEqual(0.00001);
    }
  });

  test('375px: lista empilhada e detalhe sem rolagem horizontal (CA19)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mockApi(page, defaultAgents);
    await page.goto('/agents');
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: new RegExp(scheduledAgent.name) }),
    ).toBeVisible();

    for (const path of [
      '/agents',
      `/agents/${longInstructionsAgent.id}`,
      `/agents/${scheduledAgent.id}/edit`,
    ]) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow, path).toBeLessThanOrEqual(0);
    }

    await page.goto(`/agents/${scheduledAgent.id}`);
    const rail = await page
      .getByRole('complementary', { name: 'Configuração' })
      .boundingBox();
    const instructions = await page
      .getByRole('heading', { name: 'Instruções', exact: true })
      .boundingBox();
    expect(rail && instructions && rail.y < instructions.y).toBe(true);
  });
});
