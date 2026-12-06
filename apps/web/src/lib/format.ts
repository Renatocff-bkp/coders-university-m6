// Formatação de datas da interface, sempre em pt-BR (a interface só existe em
// português).

const LOCALE = 'pt-BR';

const absoluteFormatter = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

const relativeFormatter = new Intl.RelativeTimeFormat(LOCALE, {
  numeric: 'auto',
});

const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 365 * 24 * 60 * 60],
  ['month', 30 * 24 * 60 * 60],
  ['week', 7 * 24 * 60 * 60],
  ['day', 24 * 60 * 60],
  ['hour', 60 * 60],
  ['minute', 60],
  ['second', 1],
];

/** Data e hora completas no fuso do navegador (ex.: "5 de dez. de 2026, 14:30"). */
export function formatDateTime(value: string | Date): string {
  return absoluteFormatter.format(toDate(value));
}

/** Data relativa (ex.: "há 5 minutos", "ontem"). */
export function formatRelative(
  value: string | Date,
  now: Date = new Date(),
): string {
  const seconds = Math.round((toDate(value).getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) {
    return relativeFormatter.format(0, 'second');
  }
  for (const [unit, size] of UNITS) {
    if (abs >= size) {
      return relativeFormatter.format(Math.round(seconds / size), unit);
    }
  }
  return relativeFormatter.format(0, 'second');
}

/**
 * Próxima execução no fuso do agente (ex.: "seg., 7 de dez., 09:00").
 */
export function formatRunInZone(value: Date, timeZone: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(value);
}

/**
 * Nome legível do fuso (ex.: "Horário de Brasília"). Cai para o id IANA se o
 * navegador não suportar `longGeneric` ou não conhecer o fuso.
 */
export function formatTimeZoneName(timeZone: string): string {
  try {
    const part = new Intl.DateTimeFormat(LOCALE, {
      timeZone,
      timeZoneName: 'longGeneric',
    })
      .formatToParts(new Date())
      .find((item) => item.type === 'timeZoneName');
    return part?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat(LOCALE).format(value);
}

function toDate(value: string | Date): Date {
  return typeof value === 'string' ? new Date(value) : value;
}

const usdFormatter = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

/** Custo estimado em USD, até 4 casas ("—" quando nulo). */
export function formatCostUsd(value: number | null): string {
  if (value === null) return '—';
  if (value > 0 && value < 0.0001) return `< ${usdFormatter.format(0.0001)}`;
  return usdFormatter.format(value);
}

const secondsFormatter = new Intl.NumberFormat(LOCALE, {
  maximumFractionDigits: 1,
});

/** Duração legível ("820 ms", "4,8 s", "2 min 5 s"; "—" quando nula). */
export function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1_000) return `${ms} ms`;
  if (ms < 60_000) return `${secondsFormatter.format(ms / 1_000)} s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1_000);
  return seconds > 0 ? `${minutes} min ${seconds} s` : `${minutes} min`;
}

/** Contagem de tokens ("—" quando nula). */
export function formatTokens(value: number | null): string {
  return value === null ? '—' : formatCount(value);
}
