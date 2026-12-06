import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  archivedAgent,
  fixtureId,
  legacyModelAgent,
  manualAgent,
  scheduledAgent,
} from '../../../test/fixtures/agents';
import { db } from '../../../test/msw/handlers';
import { renderApp } from '../../../test/render';

describe('detalhe do agente', () => {
  beforeEach(() => db.reset());

  it('mostra cabeçalho, instruções e trilho de configuração', async () => {
    renderApp(`/agents/${scheduledAgent.id}`);
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: scheduledAgent.name,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(scheduledAgent.description)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar' })).toHaveAttribute(
      'href',
      `/agents/${scheduledAgent.id}/edit`,
    );
    const run = screen.getByRole('button', { name: 'Executar' });
    expect(run).not.toHaveAttribute('aria-disabled');
    const rail = screen.getByRole('complementary', { name: 'Configuração' });
    expect(
      within(rail).getByRole('link', { name: 'Versão 3' }),
    ).toHaveAttribute('href', `/agents/${scheduledAgent.id}/versions`);
    const tabs = screen.getByRole('navigation', { name: 'Seções do agente' });
    expect(
      within(tabs).getByRole('link', { name: 'Configuração' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(within(rail).getByText('Permitida')).toBeInTheDocument();
    expect(
      await within(rail).findByText(/segunda-feira a sexta-feira/),
    ).toBeInTheDocument();
    expect(document.title).toBe(`${scheduledAgent.name} — Agentes`);
  });

  it('mostra "Sem agenda" com o cron desligado', async () => {
    renderApp(`/agents/${manualAgent.id}`);
    expect(await screen.findByText('Sem agenda')).toBeInTheDocument();
    expect(screen.getByText('GPT-5.6 Luna')).toBeInTheDocument();
  });

  it('agente arquivado não tem Editar nem Arquivar e mostra o aviso', async () => {
    renderApp(`/agents/${archivedAgent.id}`);
    expect(
      await screen.findByText(
        'Este agente está arquivado e não pode ser editado',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Editar' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Mais ações' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Arquivado', { selector: '[data-slot=badge]' }),
    ).toBeInTheDocument();
  });

  it('modelo fora da lista mostra o id cru e o aviso (CA21)', async () => {
    renderApp(`/agents/${legacyModelAgent.id}`);
    expect(await screen.findByText('openai/gpt-4o')).toHaveAttribute(
      'translate',
      'no',
    );
    expect(
      screen.getByText(
        'Este modelo não está mais disponível. Escolha outro ao editar o agente.',
      ),
    ).toBeInTheDocument();
  });

  it('404 mostra "Agente não encontrado" (CA14)', async () => {
    renderApp(`/agents/${fixtureId(777)}`);
    expect(
      await screen.findByRole('heading', { name: 'Agente não encontrado' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver agentes' })).toHaveAttribute(
      'href',
      '/agents',
    );
    expect(document.title).toBe('Agente não encontrado — Agentes');
  });
});
