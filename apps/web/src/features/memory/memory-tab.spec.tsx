import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { manualAgent, scheduledAgent } from '../../test/fixtures/agents';
import { scheduledAgentRuns } from '../../test/fixtures/runs';
import { API, db } from '../../test/msw/handlers';
import { server } from '../../test/msw/server';
import { renderApp } from '../../test/render';

const memoryItems = async () =>
  within(
    await screen.findByRole('list', { name: 'Memórias do agente' }),
  ).getAllByRole('listitem');

describe('aba Memória', () => {
  beforeEach(() => db.reset());

  it('lista as memórias da mais nova para a mais antiga, com a origem', async () => {
    renderApp(`/agents/${scheduledAgent.id}/memory`);
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Memória' }),
    ).toBeInTheDocument();
    const items = await memoryItems();
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('resumo em tópicos curtos');
    expect(
      within(items[0]).getByRole('link', { name: /Execução/ }),
    ).toHaveAttribute('href', `/runs/${scheduledAgentRuns[0].id}`);
    expect(within(items[1]).getByText('Execução apagada')).toBeInTheDocument();
    expect(screen.getByText('2 memórias')).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Seções do agente' });
    expect(within(tabs).getByRole('link', { name: 'Memória' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(document.title).toBe(`Memória · ${scheduledAgent.name} — Agentes`);
  });

  it('estado vazio explica como o agente cria memórias', async () => {
    renderApp(`/agents/${manualAgent.id}/memory`);
    expect(
      await screen.findByRole('heading', { name: 'Nenhuma memória ainda' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/o agente guarda aqui os fatos que valem/),
    ).toBeInTheDocument();
  });

  it('avisa quando a memória do agente está desligada', async () => {
    const agent = db.find(scheduledAgent.id)!;
    agent.memory = { enabled: false };
    renderApp(`/agents/${scheduledAgent.id}/memory`);
    expect(
      await screen.findByText('A memória deste agente está desligada'),
    ).toBeInTheDocument();
  });

  it('esquecer pede confirmação e remove a memória', async () => {
    const { user } = renderApp(`/agents/${scheduledAgent.id}/memory`);
    const [first] = await screen.findAllByRole('button', {
      name: /^Esquecer memória:/,
    });
    await user.click(first);
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Esquecer esta memória?',
    });
    expect(dialog).toHaveTextContent('resumo em tópicos curtos');

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    expect(db.memories.get(scheduledAgent.id)).toHaveLength(2);

    await user.click(first);
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Esquecer memória',
      }),
    );
    expect(await screen.findByText('Memória esquecida')).toBeInTheDocument();
    await waitFor(async () => expect(await memoryItems()).toHaveLength(1));
    expect(db.memories.get(scheduledAgent.id)).toHaveLength(1);
    expect(screen.getByText('1 memória')).toBeInTheDocument();
  });

  it('mostra o erro e permite tentar de novo', async () => {
    server.use(
      http.get(`${API}/agents/:id/memories`, () =>
        HttpResponse.json({ statusCode: 500 }, { status: 500 }),
      ),
    );
    renderApp(`/agents/${scheduledAgent.id}/memory`);
    expect(
      await screen.findByText('Não foi possível carregar a memória.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Tentar de novo/ }),
    ).toBeInTheDocument();
  });
});

describe('notas e memórias na página da execução', () => {
  beforeEach(() => db.reset());

  it('mostra as notas e as memórias gravadas pela execução', async () => {
    const run = db.findRun(scheduledAgentRuns[0].id)!;
    run.notes = { cliente: 'ACME', 'prs.abertos': '3' };
    run.memoriesSaved = [{ id: 'm1', content: 'Prefere tópicos.' }];
    renderApp(`/runs/${run.id}`);
    const notes = await screen.findByRole('region', {
      name: 'Notas da execução',
    });
    expect(within(notes).getByText('cliente')).toBeInTheDocument();
    expect(within(notes).getByText('ACME')).toBeInTheDocument();
    const memories = screen.getByRole('region', {
      name: 'Memórias gravadas nesta execução',
    });
    expect(within(memories).getByText('Prefere tópicos.')).toBeInTheDocument();
    expect(
      within(memories).getByRole('link', { name: 'Ver toda a memória' }),
    ).toHaveAttribute('href', `/agents/${scheduledAgent.id}/memory`);
  });

  it('execução terminada sem notas não mostra as seções', async () => {
    renderApp(`/runs/${scheduledAgentRuns[0].id}`);
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Entrada' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Notas da execução' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', {
        name: 'Memórias gravadas nesta execução',
      }),
    ).not.toBeInTheDocument();
  });
});
