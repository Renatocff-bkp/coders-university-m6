import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadCronTools } from './cron';

describe('cron', () => {
  beforeEach(() => {
    // Sábado, 5 de dezembro de 2026, 12:00 UTC.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T12:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('descreve a agenda em português com relógio de 24h', async () => {
    const { describeCron } = await loadCronTools();
    expect(describeCron('0 9 * * 1-5')).toBe(
      'Às 09:00, de segunda-feira a sexta-feira',
    );
    expect(describeCron('30 14 * * *')).toBe('Às 14:30');
  });

  it('calcula as próximas execuções no fuso do agente', async () => {
    const { nextRuns } = await loadCronTools();
    const saoPaulo = nextRuns('0 9 * * 1-5', 'America/Sao_Paulo', 3);
    expect(saoPaulo.map((run) => run.toISOString())).toEqual([
      '2026-12-07T12:00:00.000Z',
      '2026-12-08T12:00:00.000Z',
      '2026-12-09T12:00:00.000Z',
    ]);
    const tokyo = nextRuns('0 9 * * 1-5', 'Asia/Tokyo', 2);
    expect(tokyo.map((run) => run.toISOString())).toEqual([
      '2026-12-07T00:00:00.000Z',
      '2026-12-08T00:00:00.000Z',
    ]);
  });

  it('valida com as mesmas regras da API (5 campos + pacote cron)', async () => {
    const { validateCron } = await loadCronTools();
    expect(validateCron('0 9 * * 1-5')).toEqual({ valid: true });
    expect(validateCron('  0 9 * * 1-5  ').valid).toBe(true);
    expect(validateCron('61 * * * *')).toEqual({
      valid: false,
      message: 'Expressão cron inválida.',
    });
    expect(validateCron('0 9 * *').valid).toBe(false);
    expect(validateCron('0 0 9 * * 1').valid).toBe(false);
    expect(validateCron('').message).toBe('Informe a expressão da agenda.');
  });
});
