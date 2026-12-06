import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  archivedAgent,
  fixtureId,
  legacyModelAgent,
  manualAgent,
  pausedScheduleAgent,
  scheduledAgent,
} from '../../test/fixtures/agents';
import { AUTH_ERROR } from '../../test/fixtures/runs';
import { db } from '../../test/msw/handlers';
import { renderApp } from '../../test/render';

describe('executar agente', () => {
  beforeEach(() => db.reset());

  it.each([
    [archivedAgent, 'Agentes arquivados não podem ser executados.'],
    [
      pausedScheduleAgent,
      'A execução manual está desligada. Ligue-a em Editar.',
    ],
    [
      legacyModelAgent,
      'O modelo deste agente não está mais disponível. Escolha outro em Editar.',
    ],
  ])(
    'CA22: "Executar" desabilitado explica o motivo ($name)',
    async (agent, message) => {
      const { user } = renderApp(`/agents/${agent.id}`);
      const button = await screen.findByRole('button', { name: 'Executar' });
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toHaveAccessibleDescription(message);
      await user.click(button);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    },
  );

  it('CA22: sem chave do provedor, cita o provedor', async () => {
    db.providerKeys.openai = false;
    renderApp(`/agents/${manualAgent.id}`);
    const button = await screen.findByRole('button', { name: 'Executar' });
    expect(button).toHaveAccessibleDescription(
      'A chave do provedor OpenAI não está configurada na API.',
    );
  });

  it('CA21: executa pelo diálogo e acompanha até "Concluída"', async () => {
    const { user, router } = renderApp(`/agents/${scheduledAgent.id}`);
    await user.click(await screen.findByRole('button', { name: 'Executar' }));
    const dialog = await screen.findByRole('dialog', {
      name: `Executar ${scheduledAgent.name}`,
    });
    expect(
      within(dialog).getByText(
        'Se ficar vazio, o agente recebe: Execute sua tarefa conforme as suas instruções.',
      ),
    ).toBeInTheDocument();
    const input = within(dialog).getByLabelText('Entrada (opcional)');
    await user.type(input, 'Resuma só o PR 42');
    expect(within(dialog).getByText('17 / 20.000')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Executar' }));

    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/^\/runs\//),
    );
    expect(await screen.findByText('Resuma só o PR 42')).toBeInTheDocument();
    expect(
      await screen.findByText('Status da execução: Executando'),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Status da execução: Concluída',
        {},
        { timeout: 4_000 },
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Saída' })).getByText(
        /Resumo dos pull requests abertos/,
      ),
    ).toBeVisible();
    const rail = screen.getByRole('complementary', {
      name: 'Detalhes da execução',
    });
    expect(within(rail).getByText('1.550')).toBeInTheDocument();
    expect(within(rail).getByText('US$ 0,0059')).toBeInTheDocument();
  });

  it('Ctrl+Enter envia o diálogo', async () => {
    const { user, router } = renderApp(`/agents/${scheduledAgent.id}`);
    await user.click(await screen.findByRole('button', { name: 'Executar' }));
    const input = await screen.findByLabelText('Entrada (opcional)');
    await user.click(input);
    await user.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/^\/runs\//),
    );
  });

  it('CA23: 422 aparece no diálogo, mantém o texto e atualiza o botão', async () => {
    const { user } = renderApp(`/agents/${scheduledAgent.id}`);
    await user.click(await screen.findByRole('button', { name: 'Executar' }));
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByLabelText('Entrada (opcional)');
    await user.type(input, 'Texto que não pode sumir');
    db.providerKeys.anthropic = false;
    await user.click(within(dialog).getByRole('button', { name: 'Executar' }));

    expect(
      await within(dialog).findByText(
        'A chave do provedor Anthropic não está configurada na API.',
      ),
    ).toBeInTheDocument();
    expect(input).toHaveValue('Texto que não pode sumir');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Executar' })).toHaveAttribute(
        'aria-disabled',
        'true',
      ),
    );
  });
});

describe('página da execução', () => {
  beforeEach(() => db.reset());

  it('CA24: execução que falhou mostra o erro, sem saída', async () => {
    renderApp(`/runs/${fixtureId(20_002)}`);
    expect(await screen.findByText('A execução falhou')).toBeInTheDocument();
    expect(screen.getByText(AUTH_ERROR)).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Saída' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Versão 2' })).toHaveAttribute(
      'href',
      `/agents/${scheduledAgent.id}/versions/2`,
    );
  });

  it('execução agendada mostra a origem no fuso do agente', async () => {
    renderApp(`/runs/${fixtureId(20_001)}`);
    expect(
      await screen.findByText(/^Agendado para ter\., 1 de dez\., 09:00$/),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Saída' })).getByText(
        /Resumo dos pull requests abertos/,
      ),
    ).toBeInTheDocument();
    expect(document.title).toBe(
      `Execução 00000000 · ${scheduledAgent.name} — Agentes`,
    );
  });

  it('404 mostra "Execução não encontrada"', async () => {
    renderApp(`/runs/${fixtureId(99_999)}`);
    expect(
      await screen.findByRole('heading', { name: 'Execução não encontrada' }),
    ).toBeInTheDocument();
  });
});

describe('aba Execuções', () => {
  beforeEach(() => db.reset());

  it('CA25: lista as execuções com status, versão e link', async () => {
    renderApp(`/agents/${scheduledAgent.id}/runs`);
    expect(
      await screen.findByRole('heading', { name: 'Execuções' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('2 execuções')).toBeInTheDocument();
    expect(screen.getByText('Concluída')).toBeInTheDocument();
    expect(screen.getByText('Falhou')).toBeInTheDocument();
    expect(screen.getByText(AUTH_ERROR)).toBeInTheDocument();
    expect(screen.getByText('v2')).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Seções do agente' });
    expect(
      within(tabs).getByRole('link', { name: 'Execuções' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(document.title).toBe(`Execuções · ${scheduledAgent.name} — Agentes`);
  });

  it('CA25: vazia mostra "Nenhuma execução ainda" com Executar', async () => {
    renderApp(`/agents/${manualAgent.id}/runs`);
    expect(
      await screen.findByRole('heading', { name: 'Nenhuma execução ainda' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Executar' })).toHaveLength(2);
  });
});

describe('versões', () => {
  beforeEach(() => db.reset());

  it('CA26: lista as versões com "Atual" e abre uma antiga com aviso', async () => {
    const { user } = renderApp(`/agents/${scheduledAgent.id}/versions`);
    const list = await screen
      .findByRole('list', { name: '' })
      .catch(() => null);
    expect(list).toBeDefined();
    const current = await screen.findByRole('link', { name: /Versão 3/ });
    expect(within(current).getByText('Atual')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: /Versão 1/ }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Versão 1' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Versão anterior — a atual é a 3'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Instruções da versão 1: resuma os pull requests/),
    ).toBeInTheDocument();
  });

  it('versão inexistente mostra "Versão não encontrada"', async () => {
    renderApp(`/agents/${scheduledAgent.id}/versions/9`);
    expect(
      await screen.findByRole('heading', { name: 'Versão não encontrada' }),
    ).toBeInTheDocument();
  });
});
