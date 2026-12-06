const SUFFIX = 'Agentes';

/** Título da aba: "Página — Agentes", ou só "Agentes". */
export function pageTitle(page?: string): string {
  return page ? `${page} — ${SUFFIX}` : SUFFIX;
}
