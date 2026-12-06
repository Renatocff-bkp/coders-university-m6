import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SchedulePreview } from './schedule-preview';

describe('SchedulePreview', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T12:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('mostra frase, fuso e as 3 próximas execuções no fuso do agente (CA5)', async () => {
    render(
      <SchedulePreview
        expression="0 9 * * 1-5"
        timeZone="America/Sao_Paulo"
        showExpression
      />,
    );
    expect(
      await screen.findByText('Às 09:00, de segunda-feira a sexta-feira'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Brasília/)).toBeInTheDocument();
    const runs = screen.getAllByRole('listitem');
    expect(runs).toHaveLength(3);
    expect(runs[0]).toHaveTextContent(/7 de dez\.?, 09:00/);
    expect(runs[2]).toHaveTextContent(/9 de dez\.?, 09:00/);
    expect(screen.getByText('0 9 * * 1-5')).toHaveAttribute('translate', 'no');
  });

  it('avisa quando a expressão é inválida', async () => {
    render(<SchedulePreview expression="61 * * * *" timeZone="UTC" />);
    expect(await screen.findByText('Expressão inválida.')).toBeInTheDocument();
  });
});
