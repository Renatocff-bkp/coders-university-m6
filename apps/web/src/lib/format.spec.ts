import { describe, expect, it } from 'vitest';

import { formatRelative, formatRunInZone, formatTimeZoneName } from './format';

describe('format', () => {
  const now = new Date('2026-12-05T12:00:00.000Z');

  it('formata datas relativas em pt-BR', () => {
    expect(formatRelative('2026-12-05T11:55:00.000Z', now)).toBe(
      'há 5 minutos',
    );
    expect(formatRelative('2026-12-04T12:00:00.000Z', now)).toBe('ontem');
    expect(formatRelative('2026-12-05T11:59:50.000Z', now)).toBe('agora');
    expect(formatRelative('2026-11-05T12:00:00.000Z', now)).toBe('mês passado');
  });

  it('formata a próxima execução no fuso informado', () => {
    const run = new Date('2026-12-07T12:00:00.000Z');
    expect(formatRunInZone(run, 'America/Sao_Paulo')).toMatch(
      /7 de dez\.?, 09:00/,
    );
    expect(formatRunInZone(run, 'Asia/Tokyo')).toMatch(/7 de dez\.?, 21:00/);
  });

  it('mostra o nome legível do fuso, ou o id se ele for desconhecido', () => {
    expect(formatTimeZoneName('America/Sao_Paulo')).toMatch(/Brasília/);
    expect(formatTimeZoneName('Not/AZone')).toBe('Not/AZone');
  });
});
