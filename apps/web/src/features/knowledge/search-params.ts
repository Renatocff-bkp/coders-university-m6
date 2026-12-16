import { DOCUMENT_STATUSES, type DocumentStatus } from './types';

export interface DocumentListSearch {
  status?: DocumentStatus;
  page: number;
}

/** Filtro e página da tabela de documentos vivem na URL. */
export function parseDocumentSearch(
  params: URLSearchParams,
): DocumentListSearch {
  const rawStatus = params.get('status');
  const status = (DOCUMENT_STATUSES as readonly string[]).includes(
    rawStatus ?? '',
  )
    ? (rawStatus as DocumentStatus)
    : undefined;
  const page = Number.parseInt(params.get('page') ?? '1', 10);
  return { status, page: Number.isInteger(page) && page > 0 ? page : 1 };
}

export function buildDocumentSearch({
  status,
  page,
}: DocumentListSearch): string {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (page > 1) params.set('page', String(page));
  const search = params.toString();
  return search ? `?${search}` : '';
}
