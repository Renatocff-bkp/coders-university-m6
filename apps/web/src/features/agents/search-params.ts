// Filtro e página da lista de agentes na URL (`?status=archived&page=2`).
import { AGENT_STATUS_FILTERS, type AgentStatusFilter } from './types';

export const PAGE_SIZE = 20;
const DEFAULT_STATUS: AgentStatusFilter = 'active';

export interface ListSearch {
  status: AgentStatusFilter;
  page: number;
}

export interface ParsedListSearch extends ListSearch {
  /** `true` quando a URL tinha valores inválidos e precisa ser corrigida. */
  invalid: boolean;
}

export function parseListSearch(params: URLSearchParams): ParsedListSearch {
  const rawStatus = params.get('status');
  const rawPage = params.get('page');

  const statusValid =
    rawStatus === null ||
    (AGENT_STATUS_FILTERS as readonly string[]).includes(rawStatus);
  const pageNumber = rawPage === null ? 1 : Number(rawPage);
  const pageValid =
    rawPage === null ||
    (/^\d+$/.test(rawPage) &&
      Number.isSafeInteger(pageNumber) &&
      pageNumber >= 1);

  const status =
    statusValid && rawStatus !== null
      ? (rawStatus as AgentStatusFilter)
      : DEFAULT_STATUS;
  const page = pageValid ? pageNumber : 1;

  // Padrões explícitos (`status=active`, `page=1`) também são "corrigidos"
  // para manter a URL canônica.
  const nonCanonical = rawStatus === DEFAULT_STATUS || rawPage === '1';

  return { status, page, invalid: !statusValid || !pageValid || nonCanonical };
}

/** Monta a query string canônica (padrões omitidos). */
export function buildListSearch({ status, page }: ListSearch): string {
  const params = new URLSearchParams();
  if (status !== DEFAULT_STATUS) params.set('status', status);
  if (page > 1) params.set('page', String(page));
  const search = params.toString();
  return search ? `?${search}` : '';
}

export function pageToOffset(page: number): number {
  return (page - 1) * PAGE_SIZE;
}

export function totalPages(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

/** Só a página na URL (`?page=2`), para as abas Execuções e Versões. */
export function parsePageSearch(params: URLSearchParams): {
  page: number;
  invalid: boolean;
} {
  const raw = params.get('page');
  if (raw === null) return { page: 1, invalid: false };
  const page = Number(raw);
  const valid = /^d+$/.test(raw) && Number.isSafeInteger(page) && page >= 1;
  return { page: valid ? page : 1, invalid: !valid || raw === '1' };
}

export function buildPageSearch(page: number): string {
  return page > 1 ? `?page=${page}` : '';
}
