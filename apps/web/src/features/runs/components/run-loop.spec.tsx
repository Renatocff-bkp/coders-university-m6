import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { completedLoop } from '../../../test/fixtures/runs';
import { RunLoopState, RunTransitions } from './run-loop';

describe('RunLoopState', () => {
  it('mostra estado, andamento do objetivo, objetivo e progresso', () => {
    render(
      <RunLoopState
        active
        loop={{
          state: 'acting',
          objective: 'Listar 3 fontes',
          goalStatus: 'in_progress',
          progress: 'Achei 1 fonte.',
        }}
      />,
    );
    const section = screen.getByRole('region', { name: 'Estado atual' });
    expect(within(section).getAllByText('Agindo')[0]).toBeInTheDocument();
    expect(within(section).getAllByText('Em andamento')[0]).toBeInTheDocument();
    expect(within(section).getByText('Listar 3 fontes')).toBeInTheDocument();
    expect(within(section).getByText('Achei 1 fonte.')).toBeInTheDocument();
  });

  it('sem progresso, avisa que nada foi registrado', () => {
    render(
      <RunLoopState
        active={false}
        loop={{
          state: 'completed',
          objective: 'x',
          goalStatus: 'blocked',
          progress: '',
        }}
      />,
    );
    expect(
      screen.getByText('Nenhum progresso registrado ainda.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Bloqueado')[0]).toBeInTheDocument();
  });
});

describe('RunTransitions', () => {
  it('lista as transições em ordem, com origem, destino e motivo', () => {
    render(<RunTransitions transitions={completedLoop('o').transitions} />);
    const items = within(
      screen.getByRole('region', { name: 'Transições' }),
    ).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Aguardando → Percebendo');
    expect(items[2]).toHaveTextContent('Raciocinando → Concluído');
    expect(items[2]).toHaveTextContent('Objetivo alcançado: resposta final.');
  });
});
