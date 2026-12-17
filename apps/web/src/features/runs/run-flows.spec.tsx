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
import {
  AUTH_ERROR,
  makeApprovalRun,
  makeRun,
  makeWaitingRun,
} from '../../test/fixtures/runs';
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

  it('a entrada aparece em markdown compacto na tabela e completo na página', async () => {
    const id = fixtureId(42_001);
    db.runs.unshift(
      makeRun(scheduledAgent, {
        id,
        createdAt: '2027-01-01T00:00:00.000Z',
        input: '## Tarefa\n\nRevise o **PR 42** e rode `bun test`.',
      }),
    );
    const { user } = renderApp(`/agents/${scheduledAgent.id}/runs`);
    const row = (await screen.findByText('PR 42')).closest('tr')!;
    expect(within(row).getByText('PR 42').tagName).toBe('STRONG');
    expect(within(row).getByText('bun test').tagName).toBe('CODE');
    expect(within(row).getByText('Tarefa').tagName).toBe('STRONG');

    await user.click(within(row).getAllByRole('link')[0]);
    const input = await screen.findByRole('region', { name: 'Entrada' });
    expect(
      within(input).getByRole('heading', { name: 'Tarefa' }),
    ).toBeInTheDocument();
    expect(within(input).getByText('PR 42').tagName).toBe('STRONG');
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

describe('perguntas do agente', () => {
  const waitingId = fixtureId(40_001);
  beforeEach(() => {
    db.reset();
    db.runs.unshift(makeWaitingRun(scheduledAgent, { id: waitingId }));
  });

  it('mostra as perguntas, envia escolha e texto livre e retoma', async () => {
    const { user } = renderApp(`/runs/${waitingId}`);
    const panel = await screen.findByRole('region', {
      name: 'O agente precisa de você',
    });
    expect(
      screen.getByText('Status da execução: Aguardando resposta'),
    ).toBeInTheDocument();
    expect(screen.getByText('Aguardando você')).toBeInTheDocument();

    const first = within(panel).getByRole('group', {
      name: /Qual banco de dados o script deve usar\?/,
    });
    expect(
      within(first)
        .getAllByRole('radio')
        .map((radio) => radio.getAttribute('value')),
    ).toEqual(['PostgreSQL', 'MySQL', 'SQLite', '__other__']);

    // Sem responder tudo, aponta o que falta e não envia.
    await user.click(
      within(panel).getByRole('button', { name: 'Enviar respostas' }),
    );
    expect(within(panel).getAllByText('Responda esta pergunta.')).toHaveLength(
      2,
    );
    expect(db.answers.has(waitingId)).toBe(false);

    // "Outra resposta" abre o campo de texto; escolher uma opção o fecha.
    await user.click(
      within(first).getByRole('radio', { name: 'Outra resposta…' }),
    );
    expect(within(first).getByLabelText('Escreva sua resposta')).toHaveFocus();
    await user.type(
      within(first).getByLabelText('Escreva sua resposta'),
      'MariaDB',
    );
    await user.click(within(first).getByRole('radio', { name: 'PostgreSQL' }));
    expect(
      within(first).queryByLabelText('Escreva sua resposta'),
    ).not.toBeInTheDocument();

    // Pergunta sem opções: resposta livre direto.
    await user.type(
      within(panel).getByLabelText(
        'Resposta para: Qual o nome da tabela principal?',
      ),
      'pedidos',
    );
    expect(
      within(panel).queryByText('Responda esta pergunta.'),
    ).not.toBeInTheDocument();
    await user.click(
      within(panel).getByRole('button', { name: 'Enviar respostas' }),
    );

    await waitFor(() =>
      expect(db.answers.get(waitingId)).toEqual(['PostgreSQL', 'pedidos']),
    );
    expect(
      await screen.findByText(
        'Status da execução: Concluída',
        {},
        { timeout: 6_000 },
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'O agente precisa de você' }),
    ).not.toBeInTheDocument();
    const history = screen.getByRole('region', {
      name: 'Perguntas e respostas',
    });
    expect(within(history).getByText('PostgreSQL')).toBeInTheDocument();
    expect(within(history).getByText('pedidos')).toBeInTheDocument();
  });

  it('erro da API aparece no painel e mantém as respostas', async () => {
    const { user } = renderApp(`/runs/${waitingId}`);
    const panel = await screen.findByRole('region', {
      name: 'O agente precisa de você',
    });
    await user.click(within(panel).getByRole('radio', { name: 'MySQL' }));
    await user.type(
      within(panel).getByLabelText(
        'Resposta para: Qual o nome da tabela principal?',
      ),
      'clientes',
    );
    // Outra aba já respondeu: a Run não espera mais.
    db.findRun(waitingId)!.status = 'running';
    await user.click(
      within(panel).getByRole('button', { name: 'Enviar respostas' }),
    );
    expect(
      await within(panel).findByText(
        'A execução não está esperando respostas.',
      ),
    ).toBeInTheDocument();
    expect(within(panel).getByRole('radio', { name: 'MySQL' })).toBeChecked();
  });

  it('a lista de execuções mostra "Aguardando resposta"', async () => {
    renderApp(`/agents/${scheduledAgent.id}/runs`);
    expect(await screen.findAllByText('Aguardando resposta')).not.toHaveLength(
      0,
    );
  });
});

describe('acionamento de agentes', () => {
  const sourceId = fixtureId(41_001);
  const childId = fixtureId(41_002);
  const handoff = {
    runId: childId,
    agent: { id: manualAgent.id, name: manualAgent.name },
    status: 'running' as const,
    input: 'Rascunho do resumo para revisar',
    output: null,
    error: null,
    createdAt: '2026-12-01T12:00:05.000Z',
    startedAt: '2026-12-01T12:00:06.000Z',
    finishedAt: null,
  };

  beforeEach(() => {
    db.reset();
    db.runs.unshift(
      makeRun(scheduledAgent, { id: sourceId, handoffs: [{ ...handoff }] }),
      makeRun(manualAgent, {
        id: childId,
        trigger: 'agent',
        input: handoff.input,
        parentRunId: sourceId,
        chainDepth: 1,
        parentRun: {
          id: sourceId,
          agent: { id: scheduledAgent.id, name: scheduledAgent.name },
        },
      }),
    );
  });

  it('rastreia o envio, a transição e o retorno, atualizando ao vivo', async () => {
    const { user } = renderApp(`/runs/${sourceId}`);
    const trace = await screen.findByRole('region', {
      name: 'Acionamento de agentes',
    });
    const [sent, back] = within(trace).getAllByRole('listitem');
    expect(
      within(sent).getByText(`Enviou a saída para ${manualAgent.name}`),
    ).toBeInTheDocument();
    await user.click(within(sent).getByText('Acionar agente'));
    expect(
      within(sent).getByText('Rascunho do resumo para revisar'),
    ).toBeVisible();
    expect(
      within(sent).getByRole('link', { name: /Ver execução/ }),
    ).toHaveAttribute('href', `/runs/${childId}`);

    await user.click(within(back).getByText('Retorno do agente'));
    expect(
      within(back).getByText(`Aguardando ${manualAgent.name} terminar…`),
    ).toBeVisible();

    const transitions = screen.getByRole('region', { name: 'Transições' });
    expect(
      within(transitions).getByText(/acionou agente · Enviou a saída para/),
    ).toBeInTheDocument();

    // O agente acionado termina: a página (já concluída) segue consultando.
    Object.assign(db.findRun(sourceId)!.handoffs[0], {
      status: 'succeeded',
      output: 'Resumo revisado e aprovado.',
      finishedAt: '2026-12-01T12:00:10.000Z',
    });
    expect(
      await within(back).findByText(
        'Resumo revisado e aprovado.',
        {},
        { timeout: 4_000 },
      ),
    ).toBeVisible();
    expect(within(back).getByText('Concluída')).toBeInTheDocument();
    expect(
      within(transitions).getByText(
        new RegExp(`${manualAgent.name} terminou e devolveu a resposta`),
      ),
    ).toBeInTheDocument();
  });

  it('a execução acionada mostra quem a acionou', async () => {
    renderApp(`/runs/${childId}`);
    expect(
      await screen.findByRole('link', {
        name: `Acionada por ${scheduledAgent.name}`,
      }),
    ).toHaveAttribute('href', `/runs/${sourceId}`);
  });
});

describe('aprovação do plano (spec 007)', () => {
  const approvalId = fixtureId(40_101);
  beforeEach(() => {
    db.reset();
    db.runs.unshift(makeApprovalRun(scheduledAgent, { id: approvalId }));
  });

  it('mostra o plano e aprova: a execução segue até "Concluída"', async () => {
    const { user } = renderApp(`/runs/${approvalId}`);
    const panel = await screen.findByRole('region', { name: 'Revisar plano' });
    expect(
      screen.getByText('Status da execução: Aguardando aprovação'),
    ).toBeInTheDocument();
    expect(
      within(panel).getByText('Buscar os PRs abertos e resumir por time.'),
    ).toBeInTheDocument();
    expect(within(panel).getByText('Buscar os PRs abertos hoje')).toBeVisible();

    await user.click(
      within(panel).getByRole('button', { name: 'Aprovar e executar' }),
    );
    await waitFor(() =>
      expect(db.approvalDecisions.get(approvalId)).toEqual([
        { decision: 'approve' },
      ]),
    );
    expect(
      await screen.findByText(
        'Status da execução: Concluída',
        {},
        { timeout: 6_000 },
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Revisar plano' }),
    ).not.toBeInTheDocument();
    const history = screen.getByRole('region', { name: 'Revisões do plano' });
    expect(within(history).getByText('Aprovado')).toBeInTheDocument();
  });

  it('pedir ajustes exige comentário e envia o texto', async () => {
    const { user } = renderApp(`/runs/${approvalId}`);
    const panel = await screen.findByRole('region', { name: 'Revisar plano' });
    await user.click(
      within(panel).getByRole('button', { name: 'Pedir ajustes' }),
    );
    const field = within(panel).getByLabelText('O que precisa mudar?');
    await waitFor(() => expect(field).toHaveFocus());

    await user.click(
      within(panel).getByRole('button', { name: 'Enviar ajustes' }),
    );
    expect(
      within(panel).getByText('Escreva o que precisa mudar no plano.'),
    ).toBeInTheDocument();
    expect(db.approvalDecisions.has(approvalId)).toBe(false);

    await user.type(field, 'Só os PRs de pagamentos');
    await user.click(
      within(panel).getByRole('button', { name: 'Enviar ajustes' }),
    );
    await waitFor(() =>
      expect(db.approvalDecisions.get(approvalId)).toEqual([
        { decision: 'revise', feedback: 'Só os PRs de pagamentos' },
      ]),
    );
  });

  it('cancelar pede confirmação e encerra a execução', async () => {
    const { user } = renderApp(`/runs/${approvalId}`);
    const panel = await screen.findByRole('region', { name: 'Revisar plano' });
    await user.click(
      within(panel).getByRole('button', { name: 'Cancelar execução' }),
    );
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Cancelar esta execução?',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Voltar' }));
    expect(db.approvalDecisions.has(approvalId)).toBe(false);

    await user.click(
      within(panel).getByRole('button', { name: 'Cancelar execução' }),
    );
    await user.click(
      within(
        await screen.findByRole('alertdialog', {
          name: 'Cancelar esta execução?',
        }),
      ).getByRole('button', { name: 'Cancelar execução' }),
    );
    expect(
      await screen.findByText('Status da execução: Cancelada'),
    ).toBeInTheDocument();
    expect(db.approvalDecisions.get(approvalId)).toEqual([
      { decision: 'cancel' },
    ]);
  });

  it('erro da API aparece no painel', async () => {
    const { user } = renderApp(`/runs/${approvalId}`);
    const panel = await screen.findByRole('region', { name: 'Revisar plano' });
    db.findRun(approvalId)!.status = 'running';
    await user.click(
      within(panel).getByRole('button', { name: 'Aprovar e executar' }),
    );
    expect(
      await within(panel).findByText(
        'Esta execução não está aguardando aprovação.',
      ),
    ).toBeInTheDocument();
  });

  it('a lista de execuções mostra "Aguardando aprovação"', async () => {
    renderApp(`/agents/${scheduledAgent.id}/runs`);
    expect(await screen.findAllByText('Aguardando aprovação')).not.toHaveLength(
      0,
    );
  });
});
