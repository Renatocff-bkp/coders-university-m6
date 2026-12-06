import {
  cronInput,
  DEFAULT_MANUAL_INPUT,
  preview,
  refusalMessage,
  resolveManualInput,
  runErrorMessage,
  timeoutMessage,
  truncateToMinute,
} from './run.rules.js';

describe('run.rules', () => {
  it('resolveManualInput faz trim e usa a mensagem padrão quando vazia', () => {
    expect(resolveManualInput('  Olá  ')).toBe('Olá');
    expect(resolveManualInput('   ')).toBe(DEFAULT_MANUAL_INPUT);
    expect(resolveManualInput(undefined)).toBe(DEFAULT_MANUAL_INPUT);
  });

  it('truncateToMinute zera segundos e milissegundos em UTC', () => {
    expect(
      truncateToMinute(new Date('2026-12-07T12:00:59.999Z')).toISOString(),
    ).toBe('2026-12-07T12:00:00.000Z');
  });

  it('cronInput formata no fuso do agente', () => {
    const at = new Date('2026-12-07T12:00:00.000Z');
    expect(cronInput(at, 'America/Sao_Paulo')).toBe(
      'Execução agendada de 07/12/2026 09:00 (America/Sao_Paulo).',
    );
    expect(cronInput(at, 'UTC')).toBe(
      'Execução agendada de 07/12/2026 12:00 (UTC).',
    );
    expect(cronInput(new Date('2026-12-31T23:30:00.000Z'), 'Asia/Tokyo')).toBe(
      'Execução agendada de 01/01/2027 08:30 (Asia/Tokyo).',
    );
  });

  it('preview compacta espaços, mantém quebras e corta em 160 caracteres', () => {
    expect(preview('  a  \r\n\n\n\nb\t c \n- d')).toBe('a\n\nb c\n- d');
    const long = preview('x'.repeat(500));
    expect(long).toHaveLength(160);
    expect(long.endsWith('…')).toBe(true);
    expect(preview(null)).toBeNull();
  });

  it('refusalMessage usa o nome do provedor', () => {
    expect(
      refusalMessage('provider_key_missing', 'anthropic/claude-haiku-5-5'),
    ).toBe('A chave do provedor Anthropic não está configurada na API.');
    expect(refusalMessage('provider_key_missing', 'openai/gpt-5.6-luna')).toBe(
      'A chave do provedor OpenAI não está configurada na API.',
    );
    expect(refusalMessage('endpoint_disabled', 'x')).toBe(
      'A execução manual está desligada para este agente.',
    );
  });

  it('timeoutMessage fala em minutos ou segundos', () => {
    expect(timeoutMessage(300_000)).toBe(
      'A execução passou do tempo limite de 5 minutos.',
    );
    expect(timeoutMessage(60_000)).toBe(
      'A execução passou do tempo limite de 1 minuto.',
    );
    expect(timeoutMessage(90_000)).toBe(
      'A execução passou do tempo limite de 90 segundos.',
    );
  });

  it.each([
    ['auth', 'O provedor recusou a chave configurada.'],
    ['rate_limit', 'O provedor limitou as requisições. Tente mais tarde.'],
    ['unavailable', 'O provedor está indisponível no momento.'],
    ['unknown', 'Erro ao chamar o provedor do modelo.'],
    ['timeout', 'A execução passou do tempo limite de 5 minutos.'],
  ] as const)('runErrorMessage(%s)', (category, message) => {
    expect(runErrorMessage(category, 300_000)).toBe(message);
  });
});
