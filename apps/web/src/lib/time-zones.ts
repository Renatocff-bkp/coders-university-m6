// Fusos IANA conhecidos pelo navegador (as mesmas regras da API: a lista de
// `Intl.supportedValuesOf('timeZone')` mais `UTC`).

export const DEFAULT_TIMEZONE = 'UTC';

let cached: { list: string[]; set: ReadonlySet<string> } | undefined;

function load() {
  if (!cached) {
    const list = Array.from(
      new Set([...Intl.supportedValuesOf('timeZone'), DEFAULT_TIMEZONE]),
    ).sort((a, b) => a.localeCompare(b));
    cached = { list, set: new Set(list) };
  }
  return cached;
}

export function listTimeZones(): string[] {
  return load().list;
}

export function timeZoneSet(): ReadonlySet<string> {
  return load().set;
}

/** Fuso do navegador, ou `UTC` se ele não for reconhecido. */
export function browserTimeZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone && load().set.has(zone) ? zone : DEFAULT_TIMEZONE;
}
