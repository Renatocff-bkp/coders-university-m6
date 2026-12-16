import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  archivedAgent,
  errorBodies,
  legacyModelAgent,
  manualAgent,
  scheduledAgent,
} from '../../../test/fixtures/agents';
import { HR_COLLECTION_ID } from '../../../test/fixtures/knowledge';
import { db } from '../../../test/msw/handlers';
import { server } from '../../../test/msw/server';
import { renderApp } from '../../../test/render';

/** Registra o corpo dos PATCH/POST sem alterar a resposta da API simulada. */
function captureBodies(method: 'post' | 'patch') {
  const bodies: unknown[] = [];
  server.use(
    http[method]('/api/agents*', async ({ request }) => {
      bodies.push(await request.clone().json());
      return undefined;
    }),
  );
  return bodies;
}

async function fillValidCreate(
  user: ReturnType<typeof renderApp>['user'],
  name = 'Novo agente',
) {
  await user.type(await screen.findByLabelText('Nome'), name);
  await user.type(
    screen.getByLabelText('Instruções'),
    'Faça um resumo diário.',
  );
}

describe('formulário de agente', () => {
  beforeEach(() => db.reset());

  describe('criar', () => {
    it('mostra os erros inline e foca o nome ao enviar vazio (CA8)', async () => {
      const { user } = renderApp('/agents/new');
      await user.click(
        await screen.findByRole('switch', { name: 'Executar em uma agenda' }),
      );
      await user.click(screen.getByRole('button', { name: 'Criar agente' }));

      expect(
        await screen.findByText('Informe o nome do agente.'),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Escreva as instruções do agente.'),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Informe a expressão da agenda.'),
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Nome')).toHaveFocus();
      expect(screen.getByLabelText('Nome')).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      expect(document.title).toBe('Novo agente — Agentes');
    });

    it('valida a expressão enquanto digita e preenche pelo atalho (CA9)', async () => {
      const { user } = renderApp('/agents/new');
      await user.click(
        await screen.findByRole('switch', { name: 'Executar em uma agenda' }),
      );
      const expression = screen.getByLabelText('Expressão da agenda (cron)');
      await user.type(expression, '61 * * * *');
      expect(
        await screen.findByText('Expressão cron inválida.'),
      ).toBeInTheDocument();

      await user.clear(expression);
      await user.click(
        screen.getByRole('button', { name: 'Dias úteis às 9h' }),
      );
      expect(expression).toHaveValue('0 9 * * 1-5');
      expect(
        await screen.findByText('Às 09:00, de segunda-feira a sexta-feira'),
      ).toBeInTheDocument();
      expect(
        screen.queryByText('Expressão cron inválida.'),
      ).not.toBeInTheDocument();
    });

    it('cria o agente, mostra o toast e abre o detalhe (CA7)', async () => {
      const bodies = captureBodies('post');
      const { user, router } = renderApp('/agents/new');
      await fillValidCreate(user, '  Resumo diário ');
      await user.click(screen.getByRole('button', { name: 'Criar agente' }));

      expect(await screen.findByText('Agente criado')).toBeInTheDocument();
      await waitFor(() =>
        expect(router.state.location.pathname).toMatch(
          /^\/agents\/[0-9a-f-]{36}$/,
        ),
      );
      expect(bodies[0]).toEqual({
        name: 'Resumo diário',
        instructions: 'Faça um resumo diário.',
        model: 'anthropic/claude-sonnet-5-5',
        tools: [],
        triggers: {
          endpoint: { enabled: true },
          agent: { enabled: false },
          cron: { enabled: false },
        },
      });
    });

    it('409 de nome duplicado vira erro no campo nome (CA10)', async () => {
      const { user } = renderApp('/agents/new');
      await fillValidCreate(user, scheduledAgent.name);
      await user.type(screen.getByLabelText(/Descrição/), 'Mantida');
      await user.click(screen.getByRole('button', { name: 'Criar agente' }));

      expect(
        await screen.findByText(
          'Já existe um agente ativo com este nome. Escolha outro nome.',
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Nome')).toHaveFocus();
      expect(screen.getByLabelText(/Descrição/)).toHaveValue('Mantida');
    });

    it('mapeia issues do 400 para os campos e o Alert do topo (CA22)', async () => {
      server.use(
        http.post('/api/agents', () =>
          HttpResponse.json(
            errorBodies.badRequest([
              {
                path: 'triggers.cron.expression',
                message: 'expressão cron inválida',
              },
              { path: '', message: 'corpo inválido' },
            ]),
            { status: 400 },
          ),
        ),
      );
      const { user } = renderApp('/agents/new');
      await fillValidCreate(user);
      await user.click(
        screen.getByRole('switch', { name: 'Executar em uma agenda' }),
      );
      await user.type(
        screen.getByLabelText('Expressão da agenda (cron)'),
        '0 9 * * *',
      );
      await user.click(screen.getByRole('button', { name: 'Criar agente' }));

      expect(
        await screen.findByText('Expressão cron inválida'),
      ).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('Corpo inválido');
      expect(screen.getByLabelText('Expressão da agenda (cron)')).toHaveFocus();
    });

    it('400 sem issues mostra a mensagem no Alert do topo', async () => {
      server.use(
        http.post('/api/agents', () =>
          HttpResponse.json(
            {
              statusCode: 400,
              error: 'Bad Request',
              message: 'Requisição inválida',
            },
            { status: 400 },
          ),
        ),
      );
      const { user } = renderApp('/agents/new');
      await fillValidCreate(user);
      await user.click(screen.getByRole('button', { name: 'Criar agente' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Requisição inválida',
      );
    });

    it('erro de rede mostra o toast e mantém o que foi digitado', async () => {
      server.use(http.post('/api/agents', () => HttpResponse.error()));
      const { user } = renderApp('/agents/new');
      await fillValidCreate(user);
      await user.click(screen.getByRole('button', { name: 'Criar agente' }));
      expect(
        await screen.findByText(
          'Não foi possível salvar. Verifique sua conexão e tente de novo.',
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Nome')).toHaveValue('Novo agente');
      expect(
        screen.getByRole('button', { name: 'Criar agente' }),
      ).toBeEnabled();
    });
  });

  describe('editar', () => {
    it('envia só as instruções alteradas e avisa a versão criada (CA11, 002-CA27)', async () => {
      const bodies = captureBodies('patch');
      const { user, router } = renderApp(`/agents/${scheduledAgent.id}/edit`);
      const instructions = await screen.findByLabelText('Instruções');
      expect(document.title).toBe(`Editar ${scheduledAgent.name} — Agentes`);
      await user.clear(instructions);
      await user.type(instructions, 'Novas instruções');
      await user.click(
        screen.getByRole('button', { name: 'Salvar alterações' }),
      );

      expect(
        await screen.findByText('Alterações salvas — versão 4 criada'),
      ).toBeInTheDocument();
      expect(bodies).toEqual([{ instructions: 'Novas instruções' }]);
      await waitFor(() =>
        expect(router.state.location.pathname).toBe(
          `/agents/${scheduledAgent.id}`,
        ),
      );
      // O trilho do detalhe mostra a versão nova (002-CA27).
      expect(
        await screen.findByRole('link', { name: 'Versão 4' }),
      ).toHaveAttribute('href', `/agents/${scheduledAgent.id}/versions`);
    });

    it('desligar a agenda envia só { enabled: false } (CA24)', async () => {
      const bodies = captureBodies('patch');
      const { user } = renderApp(`/agents/${scheduledAgent.id}/edit`);
      await user.click(
        await screen.findByRole('switch', { name: 'Executar em uma agenda' }),
      );
      await user.click(
        screen.getByRole('button', { name: 'Salvar alterações' }),
      );
      expect(await screen.findByText('Alterações salvas')).toBeInTheDocument();
      expect(bodies).toEqual([{ triggers: { cron: { enabled: false } } }]);
    });

    it('modelo fora da lista bloqueia o envio até a troca (CA21)', async () => {
      const bodies = captureBodies('patch');
      const { user } = renderApp(`/agents/${legacyModelAgent.id}/edit`);
      expect(
        await screen.findByText('Escolha um modelo disponível.'),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('combobox', { name: 'Modelo' }),
      ).toHaveTextContent('Escolha um modelo');

      await user.type(screen.getByLabelText(/Descrição/), ' mais');
      await user.click(
        screen.getByRole('button', { name: 'Salvar alterações' }),
      );
      expect(
        await screen.findByText('Escolha um modelo disponível.'),
      ).toBeInTheDocument();
      expect(bodies).toHaveLength(0);
    });

    it('409 com agente arquivado leva ao detalhe com o aviso (CA23)', async () => {
      server.use(
        http.patch('/api/agents/:id', ({ params }) => {
          const agent = db.find(String(params.id));
          if (agent) agent.status = 'archived';
          return HttpResponse.json(errorBodies.archivedConflict, {
            status: 409,
          });
        }),
      );
      const { user, router } = renderApp(`/agents/${manualAgent.id}/edit`);
      await user.type(await screen.findByLabelText('Nome'), ' 2');
      await user.click(
        screen.getByRole('button', { name: 'Salvar alterações' }),
      );

      await waitFor(() =>
        expect(router.state.location.pathname).toBe(
          `/agents/${manualAgent.id}`,
        ),
      );
      // O detalhe re-renderiza ao receber o agente atualizado: consulta de novo
      // a cada tentativa em vez de guardar um nó que pode ser substituído.
      await waitFor(() =>
        expect(
          screen.getByText('Este agente está arquivado e não pode ser editado'),
        ).toBeInTheDocument(),
      );
    });

    it('409 com agente ativo mostra o erro de nome duplicado (CA23)', async () => {
      server.use(
        http.patch('/api/agents/:id', () =>
          HttpResponse.json(errorBodies.nameConflict, { status: 409 }),
        ),
      );
      const { user } = renderApp(`/agents/${manualAgent.id}/edit`);
      await user.type(await screen.findByLabelText('Nome'), ' 2');
      await user.click(
        screen.getByRole('button', { name: 'Salvar alterações' }),
      );
      expect(
        await screen.findByText(
          'Já existe um agente ativo com este nome. Escolha outro nome.',
        ),
      ).toBeInTheDocument();
    });

    it('agente arquivado mostra o aviso sem formulário (RF19)', async () => {
      renderApp(`/agents/${archivedAgent.id}/edit`);
      expect(
        await screen.findByText(
          'Este agente está arquivado e não pode ser editado',
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Salvar alterações' }),
      ).not.toBeInTheDocument();
    });

    it('sair com alterações não salvas pede confirmação (CA12)', async () => {
      const { user, router } = renderApp(`/agents/${scheduledAgent.id}/edit`);
      await user.type(await screen.findByLabelText('Nome'), ' editado');
      await user.click(
        screen.getByRole('link', { name: 'Agentes', current: false }),
      );

      expect(
        await screen.findByRole('alertdialog', {
          name: 'Descartar alterações?',
        }),
      ).toBeInTheDocument();
      await user.click(
        screen.getByRole('button', { name: 'Continuar editando' }),
      );
      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
      );
      expect(router.state.location.pathname).toBe(
        `/agents/${scheduledAgent.id}/edit`,
      );
      expect(screen.getByLabelText('Nome')).toHaveValue(
        `${scheduledAgent.name} editado`,
      );
    });
  });

  describe('temperatura e modo de execução', () => {
    it('escolhe single shot e temperatura com vírgula; o detalhe mostra os dois', async () => {
      const bodies = captureBodies('patch');
      const { user } = renderApp(`/agents/${scheduledAgent.id}/edit`);
      const loop = await screen.findByRole('radio', { name: /^Loop/ });
      expect(loop).toBeChecked();
      expect(
        screen.queryByText(/No modo single shot o agente não usa ferramentas/),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole('radio', { name: /^Single shot/ }));
      expect(
        screen.getByText(/No modo single shot o agente não usa ferramentas/),
      ).toBeInTheDocument();
      await user.type(screen.getByLabelText(/Temperatura/), '0,7');
      await user.click(
        screen.getByRole('button', { name: 'Salvar alterações' }),
      );

      expect(
        await screen.findByText('Alterações salvas — versão 4 criada'),
      ).toBeInTheDocument();
      expect(bodies).toEqual([
        { temperature: 0.7, executionMode: 'single_shot' },
      ]);
      const rail = await screen.findByRole('complementary', {
        name: 'Configuração',
      });
      expect(await within(rail).findByText('Single shot')).toBeInTheDocument();
      expect(within(rail).getByText('0,7')).toBeInTheDocument();
    });

    it('temperatura fora de 0 a 2 bloqueia; apagar volta ao padrão', async () => {
      const agent = db.find(scheduledAgent.id)!;
      agent.temperature = 1.5;
      const bodies = captureBodies('patch');
      const { user } = renderApp(`/agents/${scheduledAgent.id}/edit`);
      const field = await screen.findByLabelText(/Temperatura/);
      expect(field).toHaveValue('1,5');

      await user.clear(field);
      await user.type(field, '3');
      await user.click(
        screen.getByRole('button', { name: 'Salvar alterações' }),
      );
      expect(
        await screen.findByText(
          'Use um número de 0 a 2 (ex.: 0,7) ou deixe vazio.',
        ),
      ).toBeInTheDocument();
      expect(bodies).toEqual([]);

      await user.clear(field);
      await user.click(
        screen.getByRole('button', { name: 'Salvar alterações' }),
      );
      await waitFor(() => expect(bodies).toEqual([{ temperature: null }]));
    });
  });

  describe('tools e trigger Agent', () => {
    it('habilita tools e encadeia um agente ativo escolhido no dropdown', async () => {
      const bodies = captureBodies('post');
      const { user } = renderApp('/agents/new');
      await fillValidCreate(user, 'Escritor');

      await user.click(screen.getByRole('switch', { name: 'Busca no Google' }));
      await user.click(
        screen.getByRole('switch', {
          name: 'Disparar outro agente ao terminar',
        }),
      );
      await user.click(
        await screen.findByRole('combobox', {
          name: 'Agente a executar ao final',
        }),
      );
      // Só agentes ativos aparecem.
      expect(
        screen.queryByRole('option', { name: archivedAgent.name }),
      ).not.toBeInTheDocument();
      await user.click(
        await screen.findByRole('option', { name: manualAgent.name }),
      );
      await user.click(screen.getByRole('button', { name: 'Criar agente' }));

      expect(await screen.findByText('Agente criado')).toBeInTheDocument();
      expect(bodies[0]).toMatchObject({
        tools: ['google_search'],
        triggers: {
          agent: { enabled: true, targetAgentId: manualAgent.id },
        },
      });
    });

    it('base de conhecimento exige coleção e envia as escolhidas (spec 005)', async () => {
      const bodies = captureBodies('post');
      const { user } = renderApp('/agents/new');
      await fillValidCreate(user, 'Atendente');

      await user.click(
        screen.getByRole('switch', { name: 'Base de conhecimento' }),
      );
      await user.click(screen.getByRole('button', { name: 'Criar agente' }));
      expect(
        await screen.findByText(
          'Escolha ao menos uma coleção para a base de conhecimento.',
        ),
      ).toBeInTheDocument();
      expect(bodies).toHaveLength(0);

      await user.click(
        screen.getByRole('combobox', { name: 'Coleções consultadas' }),
      );
      await user.click(
        await screen.findByRole('option', { name: /Políticas de RH/ }),
      );
      await user.keyboard('{Escape}');
      expect(
        within(
          screen.getByRole('list', { name: 'Coleções escolhidas' }),
        ).getByText('Políticas de RH'),
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Criar agente' }));

      expect(await screen.findByText('Agente criado')).toBeInTheDocument();
      expect(bodies[0]).toMatchObject({
        tools: ['knowledge_search'],
        knowledgeCollectionIds: [HR_COLLECTION_ID],
      });
    });

    it('trigger Agent ligado sem agente escolhido bloqueia o envio', async () => {
      const bodies = captureBodies('post');
      const { user } = renderApp('/agents/new');
      await fillValidCreate(user);
      await user.click(
        screen.getByRole('switch', {
          name: 'Disparar outro agente ao terminar',
        }),
      );
      await user.click(screen.getByRole('button', { name: 'Criar agente' }));
      expect(
        await screen.findByText(
          'Escolha o agente que será executado ao final.',
        ),
      ).toBeInTheDocument();
      expect(bodies).toHaveLength(0);
    });

    it('na edição, o próprio agente não aparece como alvo', async () => {
      const { user } = renderApp(`/agents/${manualAgent.id}/edit`);
      await user.click(
        await screen.findByRole('switch', {
          name: 'Disparar outro agente ao terminar',
        }),
      );
      await user.click(
        await screen.findByRole('combobox', {
          name: 'Agente a executar ao final',
        }),
      );
      expect(
        await screen.findByRole('option', { name: scheduledAgent.name }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('option', { name: manualAgent.name }),
      ).not.toBeInTheDocument();
    });
  });
});
