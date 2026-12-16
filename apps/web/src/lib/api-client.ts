// Cliente HTTP único da web. Todas as chamadas à API interna passam por aqui.

const API_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
const REQUEST_TIMEOUT_MS = 15_000;
/** Envio de arquivos (até 20 × 25 MB) pode levar minutos. */
const UPLOAD_TIMEOUT_MS = 5 * 60_000;

export interface FieldError {
  /** Caminho do campo em notação de ponto (`""` quando não há campo). */
  path: string;
  message: string;
}

/**
 * Erro de uma chamada à API. `status` é `0` para falha de rede ou timeout
 * (a requisição não teve resposta).
 */
export class ApiError extends Error {
  readonly status: number;
  readonly fieldErrors?: FieldError[];
  /** Código de erro de domínio, quando a API manda (ex.: `duplicate`). */
  readonly code?: string;
  /** Corpo do erro, para campos extras (ex.: `documentId`). */
  readonly body?: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    fieldErrors?: FieldError[],
    extra: { code?: string; body?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.code = extra.code;
    this.body = extra.body;
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  signal?: AbortSignal;
}

export async function apiRequest<T>(
  path: string,
  { method = 'GET', body, query, signal }: RequestOptions = {},
): Promise<T> {
  const url = buildUrl(path, query);
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers:
        body === undefined
          ? { Accept: 'application/json' }
          : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    // Cancelamento pedido por quem chamou (ex.: TanStack Query) segue adiante.
    if (signal?.aborted) {
      throw error;
    }
    throw new ApiError(0, 'Não foi possível conectar à API.');
  }

  if (!response.ok) {
    throw await toApiError(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | undefined>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  const search = params.toString();
  return `${API_URL}${path}${search ? `?${search}` : ''}`;
}

interface ErrorBody {
  message?: unknown;
  issues?: unknown;
  code?: unknown;
  [key: string]: unknown;
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: ErrorBody | undefined;
  try {
    body = (await response.json()) as ErrorBody;
  } catch {
    body = undefined;
  }
  return errorFromBody(response.status, body);
}

function errorFromBody(status: number, body: ErrorBody | undefined): ApiError {
  return new ApiError(
    status,
    readMessage(body?.message) ?? defaultMessage(status),
    readIssues(body?.issues),
    {
      code: typeof body?.code === 'string' ? body.code : undefined,
      body: body && typeof body === 'object' ? body : undefined,
    },
  );
}

/**
 * Envia `FormData` com progresso (0–1). Usa XHR porque o `fetch` não informa
 * o progresso do envio. Mesmo contrato de erros de `apiRequest`.
 */
export function apiUpload<T>(
  path: string,
  form: FormData,
  {
    onProgress,
    signal,
  }: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', buildUrl(path));
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(event.loaded / event.total);
      }
    };
    xhr.onload = () => {
      let body: unknown;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : undefined;
      } catch {
        body = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(body as T);
      } else {
        reject(errorFromBody(xhr.status, body as ErrorBody | undefined));
      }
    };
    const fail = () =>
      reject(new ApiError(0, 'Não foi possível conectar à API.'));
    xhr.onerror = fail;
    xhr.ontimeout = fail;
    xhr.onabort = () =>
      reject(
        signal?.reason ?? new DOMException('Envio cancelado', 'AbortError'),
      );
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

function readMessage(message: unknown): string | undefined {
  if (typeof message === 'string' && message.length > 0) {
    return message;
  }
  if (Array.isArray(message)) {
    const texts = message.filter(
      (item): item is string => typeof item === 'string',
    );
    return texts.length > 0 ? texts.join(' ') : undefined;
  }
  return undefined;
}

function readIssues(issues: unknown): FieldError[] | undefined {
  if (!Array.isArray(issues)) {
    return undefined;
  }
  return issues.flatMap((issue: unknown) => {
    if (
      typeof issue === 'object' &&
      issue !== null &&
      'message' in issue &&
      typeof issue.message === 'string'
    ) {
      const path =
        'path' in issue && typeof issue.path === 'string' ? issue.path : '';
      return [{ path, message: issue.message }];
    }
    return [];
  });
}

function defaultMessage(status: number): string {
  if (status >= 500) {
    return 'A API encontrou um erro interno.';
  }
  return `A API respondeu com erro (${status}).`;
}
