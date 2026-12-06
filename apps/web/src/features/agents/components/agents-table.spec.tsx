import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  archivedAgent,
  manyAgents,
  scheduledAgent,
} from '../../../test/fixtures/agents';
import { db } from '../../../test/msw/handlers';
import { server } from '../../../test/msw/server';
import { renderApp } from '../../../test/render';

describe('lista de agentes', () => {
  beforeEach(() => db.reset());

  it('mostra carregando e depois a tabela com modelo, como roda e status', async () => {
    renderApp('/agents');
    expect(screen.getByText('Carregando agentes…')).toBeInTheDocument();
    const link = await screen.findByRole('link', { name: scheduledAgent.name });
    expect(link).toHaveAttribute('href', `/agents/${scheduledAgent.id}`);
    const row = link.closest('tr') as HTMLElement;
    expect(within(row).getByText('Claude Sonnet 5.5')).toBeInTheDocument();
    expect(within(row).getByText('Manual')).toBeInTheDocument();
    expect(within(row).getByText('Agendado')).toBeInTheDocument();
    expect(within(row).getByText('Ativo')).toBeInTheDocument();
    expect(screen.queryByText(archivedAgent.name)).not.toBeInTheDocument();
  });

  it('mostra o id cru de modelo desconhecido', async () => {
    renderApp('/agents');
    expect(await screen.findByText('openai/gpt-4o')).toHaveAttribute(
      'translate',
      'no',
    );
  });

  it('pagina de 20 em 20 com a página na URL (CA2)', async () => {
    db.reset([...manyAgents(25), ...manyAgents(3, 'archived')]);
    const { router } = renderApp('/agents?page=2');
    expect(
      await screen.findByRole('link', { name: 'Agente 21' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(1 + 5);
    expect(screen.getByText('25 agentes ativos')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?page=2');
  });

  it('filtra arquivados e todos', async () => {
    db.reset([...manyAgents(25), ...manyAgents(3, 'archived')]);
    renderApp('/agents?status=archived');
    expect(await screen.findByText('3 agentes arquivados')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Arquivados' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('corrige URL inválida sem nova entrada no histórico (CA25)', async () => {
    const { router } = renderApp('/agents?status=foo&page=abc');
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('volta para a última página válida quando a página passa do fim', async () => {
    db.reset(manyAgents(25));
    const { router } = renderApp('/agents?page=9');
    await waitFor(() => expect(router.state.location.search).toBe('?page=2'));
  });

  it('mostra o estado vazio com "Criar agente" (CA3)', async () => {
    db.reset([]);
    renderApp('/agents');
    expect(await screen.findByText('Nenhum agente ainda')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Criar agente' })).toHaveAttribute(
      'href',
      '/agents/new',
    );
  });

  it('mostra o vazio específico do filtro de arquivados', async () => {
    db.reset(manyAgents(2));
    renderApp('/agents?status=archived');
    expect(
      await screen.findByText('Nenhum agente arquivado.'),
    ).toBeInTheDocument();
  });

  it('mostra o erro e "Tentar de novo" refaz a requisição (CA3)', async () => {
    let calls = 0;
    server.use(
      http.get('/api/agents', () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.error()
          : HttpResponse.json({ items: [], total: 0, limit: 20, offset: 0 });
      }),
    );
    const { user } = renderApp('/agents');
    expect(
      await screen.findByText('Não foi possível carregar os agentes.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Nenhum agente ainda')).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('define o título da aba', async () => {
    renderApp('/agents');
    await screen.findByRole('link', { name: scheduledAgent.name });
    expect(document.title).toBe('Agentes');
  });
});
