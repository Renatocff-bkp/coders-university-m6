import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { RunStep } from '../types';
import { groupByIteration, RunSteps } from './run-steps';

function step(index: number, overrides: Partial<RunStep> = {}): RunStep {
  return {
    index,
    type: 'model',
    phase: null,
    iteration: null,
    text: `passo ${index}`,
    inputTokens: null,
    outputTokens: null,
    finishReason: null,
    ...overrides,
  };
}

const loop: RunStep[] = [
  step(0, { type: 'perception', phase: 'perceive', iteration: 1 }),
  step(1, { phase: 'reason', iteration: 1, inputTokens: 10, outputTokens: 5 }),
  step(2, { type: 'tool_call', phase: 'act', iteration: 1 }),
  step(3, { type: 'error', phase: 'observe', iteration: 1 }),
  step(4, { type: 'perception', phase: 'perceive', iteration: 2 }),
  step(5, { phase: 'reason', iteration: 2 }),
];

describe('RunSteps', () => {
  it('agrupa os passos do loop por iteração, com a fase de cada um', () => {
    render(<RunSteps steps={loop} />);

    const first = screen.getByRole('listitem', { name: 'Iteração 1' });
    const phases = within(first)
      .getAllByRole('listitem')
      .map((item) => item.querySelector('summary')?.textContent);
    expect(phases).toEqual([
      'Passo 1PerceberPercepção',
      'Passo 2RaciocinarModelo10 entrada · 5 saída',
      'Passo 3AgirChamada de ferramenta',
      'Passo 4ObservarErro',
    ]);
    expect(
      within(screen.getByRole('listitem', { name: 'Iteração 2' })).getAllByRole(
        'listitem',
      ),
    ).toHaveLength(2);
  });

  it('Runs antigas, sem fase, seguem em lista simples', () => {
    render(<RunSteps steps={[step(0, { inputTokens: 3, outputTokens: 2 })]} />);
    expect(screen.queryByText(/Iteração/)).not.toBeInTheDocument();
    expect(screen.getByText('Modelo')).toBeInTheDocument();
    expect(screen.getByText(/3 entrada/)).toBeInTheDocument();
  });

  it('groupByIteration só junta passos consecutivos da mesma volta', () => {
    expect(
      groupByIteration(loop).map((g) => [g.number, g.steps.length]),
    ).toEqual([
      [1, 4],
      [2, 2],
    ]);
  });
});
